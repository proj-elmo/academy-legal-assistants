/**
 * Continuing Professional Development and annual certification maintenance.
 *
 * The Academy's CPD programme is an internal professional development standard. It is not
 * externally accredited and must never be described as counting towards any other body's scheme.
 *
 * Pure date and requirement rules live in src/lib/engine/cpd-period.ts; this module stores the
 * outcome: `verifications` holds the current annual certification period (valid_from, valid_until),
 * `certification_periods` its history and `cpd_completions` one row per unit passed.
 */
import { all, first, parseJson, run } from "./db";
import { newId } from "./crypto";
import { getSettings } from "./settings";
import { getMemberStatus, type MemberStatus, COURSE_ID } from "./status";
import { refreshProfileTier } from "./directory";
import { sendEmail } from "./email";
import { audit } from "./security";
import { track } from "./analytics";
import { awardXp, evaluateAchievements, masteryMap } from "./learning";
import { disabledIds } from "./overrides";
import { fmtDate } from "./time";
import { CPD_CATALOGUE, cpdIndex, cpdUnitIds, getCpdUnit } from "../content";
import type { CpdUnit } from "../content/types";
import {
  DAY, addMonths, canReinstate, decideAtPeriodEnd, firstPeriod, reinstatementWindow, reminderDue, type CpdCompletion, type Period,
} from "../engine/cpd-period";

export const CPD_XP = 60;

// ============================================================ access

export type CpdAccessReason = "admin" | "member" | "not-certified" | "complete-pending" | "no-membership";
export interface CpdAccess { ok: boolean; reason: CpdAccessReason; status: MemberStatus; message: string; cta?: [string, string] }

/** Who may study and be assessed on CPD units: certified members with an active membership, and administrators. */
export async function cpdAccess(user: { id: string; role?: string }): Promise<CpdAccess> {
  const status = await getMemberStatus(user.id);
  if (status.certificate && status.subscriptionActive) return { ok: true, reason: "member", status, message: "" };
  if (user.role === "admin") return { ok: true, reason: "admin", status, message: "Administrator access: you can open every unit and take assessments for review." };
  if (status.certificate)
    return {
      ok: false, reason: "no-membership", status,
      message: "CPD units are included with an active membership. Your ALA certification remains yours; renew your membership to study units and keep your certification active.",
      cta: ["/membership/manage", "Manage membership"],
    };
  const complete = await first<{ product: string }>("SELECT product FROM enrolments WHERE user_id = ? AND course_id = ? AND status = 'active'", user.id, COURSE_ID).catch(() => null);
  if (complete?.product === "complete")
    return {
      ok: false, reason: "complete-pending", status,
      message: "Your CPD access begins when you certify. ALA Complete includes twelve months of membership and the full CPD library from the day your certificate is issued.",
      cta: ["/learn", "Continue your programme"],
    };
  return {
    ok: false, reason: "not-certified", status,
    message: "The CPD library is for ALA Certified members with an active membership. Certify first, then keep your certification active by completing CPD units each year.",
    cta: ["/pricing", "See the programme"],
  };
}

// ============================================================ units

/** Enabled units (an administrator may switch a unit off through content_overrides). */
export async function enabledCpdUnits() {
  const [idx, off] = await Promise.all([cpdIndex(), disabledIds()]);
  return idx.filter((u) => !off.has(u.id));
}

export async function getEnabledCpdUnit(id: string): Promise<CpdUnit | null> {
  if (!/^cpd-\d{3}$/.test(id)) return null;
  if ((await disabledIds()).has(id)) return null;
  return getCpdUnit(id);
}

export interface CompletionRow { id: string; unit_id: string; assessment_id: string | null; score: number; competencies_json: string; completed_at: number }

export async function userCompletions(userId: string): Promise<CompletionRow[]> {
  return all<CompletionRow>("SELECT id, unit_id, assessment_id, score, competencies_json, completed_at FROM cpd_completions WHERE user_id = ? ORDER BY completed_at DESC", userId);
}

const asCompletions = (rows: { unit_id: string; completed_at: number }[]): CpdCompletion[] => rows.map((r) => ({ unitId: r.unit_id, at: r.completed_at }));

// ============================================================ periods

export interface PeriodRow { id: string; user_id: string; starts_at: number; ends_at: number; outcome: string | null; cpd_completed: number; reason: string | null; created_at: number }

export async function periodHistory(userId: string): Promise<PeriodRow[]> {
  return all<PeriodRow>("SELECT * FROM certification_periods WHERE user_id = ? ORDER BY starts_at DESC LIMIT 50", userId);
}

async function setPeriod(userId: string, p: Period, renewedAt: number | null) {
  const t = Date.now();
  await run(
    `INSERT INTO verifications (user_id, valid_from, valid_until, last_revalidated_at, updated_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET valid_from = excluded.valid_from, valid_until = excluded.valid_until,
       last_revalidated_at = COALESCE(excluded.last_revalidated_at, verifications.last_revalidated_at), updated_at = excluded.updated_at`,
    userId, p.start, p.end, renewedAt, t,
  );
}

async function insertPeriodRow(userId: string, p: Period, reason: "certified" | "renewed" | "reinstated") {
  const exists = await first("SELECT id FROM certification_periods WHERE user_id = ? AND starts_at = ?", userId, p.start);
  if (exists) return;
  await run(
    "INSERT INTO certification_periods (id, user_id, starts_at, ends_at, outcome, cpd_completed, reason, created_at) VALUES (?, ?, ?, ?, 'current', 0, ?, ?)",
    newId("cp_"), userId, p.start, p.end, reason, Date.now(),
  );
}

/**
 * Start the first annual certification period at certification: [issue date, +12 months).
 * Called by issueCertificate (and the dev certify aid). Idempotent.
 */
export async function startFirstPeriod(userId: string, issuedAt: number) {
  const ver = await first<{ valid_from: number | null; valid_until: number | null }>("SELECT valid_from, valid_until FROM verifications WHERE user_id = ?", userId);
  const p = firstPeriod(issuedAt);
  // Keep an existing later period (e.g. a reinstatement) rather than winding it back.
  if (ver?.valid_until && ver.valid_from && ver.valid_from > issuedAt) return;
  await setPeriod(userId, p, null);
  await insertPeriodRow(userId, p, "certified");
}

/**
 * Make sure a certificate holder has a period on record (backfills holders certified before
 * CPD existed, or whose verification row was created by older code paths).
 */
export async function ensurePeriod(userId: string): Promise<boolean> {
  const cert = await first<{ issued_at: number }>("SELECT issued_at FROM certificates WHERE user_id = ? AND course_id = ? AND status = 'valid'", userId, COURSE_ID);
  if (!cert) return false;
  const ver = await first<{ valid_from: number | null; valid_until: number | null }>("SELECT valid_from, valid_until FROM verifications WHERE user_id = ?", userId);
  if (!ver?.valid_from || !ver.valid_until) {
    await startFirstPeriod(userId, cert.issued_at);
    return true;
  }
  const row = await first("SELECT id FROM certification_periods WHERE user_id = ? AND starts_at = ?", userId, ver.valid_from);
  if (!row) await insertPeriodRow(userId, { start: ver.valid_from, end: ver.valid_until }, ver.valid_from === cert.issued_at ? "certified" : "renewed");
  return true;
}

async function userContact(userId: string) {
  return first<{ email: string; name: string; status: string }>("SELECT email, name, status FROM users WHERE id = ?", userId);
}

async function once(userId: string, kind: string, ref: string): Promise<boolean> {
  const r = await run("INSERT OR IGNORE INTO notifications_sent (user_id, kind, ref, sent_at) VALUES (?, ?, ?, ?)", userId, kind, ref, Date.now());
  return (r.meta.changes ?? 0) > 0;
}

export type MaintainResult = { actions: ("renewed" | "lapsed" | "reinstated")[] };

/**
 * The certification state machine for one holder. Safe to call at any time and repeatedly:
 * from the daily job, after a CPD pass and when the CPD dashboard loads.
 *  - period ended, requirement met, membership active → renew into [end, end + 12 months)
 *  - period ended otherwise → lapse (badge and directory fall back to "certified")
 *  - lapsed, membership active, enough units in the last 12 months → reinstate from now
 */
export async function maintainCertification(userId: string, now = Date.now()): Promise<MaintainResult> {
  const actions: MaintainResult["actions"] = [];
  if (!(await ensurePeriod(userId))) return { actions };
  const s = await getSettings();
  const required = s.cpd.unitsRequired;
  // A unit counts once, in the period of its first pass: passing it again later does not count.
  const rows = await all<{ unit_id: string; completed_at: number }>("SELECT unit_id, MIN(completed_at) AS completed_at FROM cpd_completions WHERE user_id = ? GROUP BY unit_id", userId);
  const completions = asCompletions(rows);
  const u = await userContact(userId);

  for (let guard = 0; guard < 6; guard++) {
    const ver = await first<{ valid_from: number; valid_until: number }>("SELECT valid_from, valid_until FROM verifications WHERE user_id = ?", userId);
    if (!ver) break;
    const period = { start: ver.valid_from, end: ver.valid_until };
    const status = await getMemberStatus(userId);
    const decision = decideAtPeriodEnd({ now, period, completions, required, membershipActive: status.subscriptionActive });
    if (decision.action === "none") break;
    const current = await first<PeriodRow>("SELECT * FROM certification_periods WHERE user_id = ? AND starts_at = ?", userId, period.start);
    if (decision.action === "renew") {
      // Claim the transition so concurrent callers cannot renew twice.
      const claim = await run("UPDATE verifications SET valid_from = ?, valid_until = ?, last_revalidated_at = ?, updated_at = ? WHERE user_id = ? AND valid_until = ?",
        decision.next.start, decision.next.end, now, now, userId, period.end);
      if (!claim.meta.changes) continue;
      if (current) await run("UPDATE certification_periods SET outcome = 'renewed', cpd_completed = ? WHERE id = ?", decision.completed, current.id);
      await insertPeriodRow(userId, decision.next, "renewed");
      await audit("system", "certification.renewed", userId, { until: decision.next.end, cpd: decision.completed });
      await track("certification_renewed", { userId });
      if (u?.status === "active" && (await once(userId, "cpd-renewed", String(decision.next.end))))
        await sendEmail("cpd-renewed", u.email, { name: u.name, date: fmtDate(decision.next.end), count: decision.completed }, userId);
      actions.push("renewed");
      continue;
    }
    // Lapse: record once per period.
    if (current && current.outcome === "current") {
      const upd = await run("UPDATE certification_periods SET outcome = 'lapsed', cpd_completed = ? WHERE id = ? AND outcome = 'current'", decision.completed, current.id);
      if (upd.meta.changes) {
        await audit("system", "certification.lapsed", userId, { ended: period.end, cpd: decision.completed });
        await track("certification_lapsed", { userId });
        if (u?.status === "active" && (await once(userId, "cpd-lapsed", String(period.end)))) {
          const reason = !status.subscriptionActive && decision.completed >= required
            ? "Your membership was not active when your certification period ended."
            : `You completed ${decision.completed} of the ${required} CPD units required for the period.`;
          await sendEmail("cpd-lapsed", u.email, { name: u.name, date: fmtDate(period.end), reason, required }, userId);
        }
        actions.push("lapsed");
      }
    }
    // Reinstatement while lapsed.
    if (canReinstate({ now, completions, required, membershipActive: status.subscriptionActive })) {
      const p = { start: now, end: addMonths(now, 12) };
      const claim = await run("UPDATE verifications SET valid_from = ?, valid_until = ?, last_revalidated_at = ?, updated_at = ? WHERE user_id = ? AND valid_until = ?",
        p.start, p.end, now, now, userId, period.end);
      if (claim.meta.changes) {
        if (current && current.outcome === "current") await run("UPDATE certification_periods SET outcome = 'lapsed' WHERE id = ?", current.id);
        await insertPeriodRow(userId, p, "reinstated");
        await audit("system", "certification.reinstated", userId, { until: p.end });
        await track("certification_reinstated", { userId });
        if (u?.status === "active" && (await once(userId, "cpd-reinstated", String(p.end))))
          await sendEmail("cpd-reinstated", u.email, { name: u.name, date: fmtDate(p.end) }, userId);
        actions.push("reinstated");
      }
    }
    break;
  }
  if (actions.length) {
    await refreshProfileTier(userId);
    await evaluateAchievements(userId);
  }
  return { actions };
}

// ============================================================ completion

export interface CpdPassResult { recorded: boolean; counted: boolean; xp: number; completedThisPeriod: number; required: number; reinstated: boolean }

/** Record a passed CPD assessment (idempotent per assessment). A unit counts once, in the period of its first pass:
 *  a later pass is recorded for the member's own record but earns no XP and does not count again. */
export async function recordCpdResult(userId: string, assessmentId: string): Promise<CpdPassResult | null> {
  const a = await first<{ kind: string; ref: string | null; passed: number | null; score: number | null; submitted_at: number | null; report_json: string | null; status: string }>(
    "SELECT kind, ref, passed, score, submitted_at, report_json, status FROM assessments WHERE id = ? AND user_id = ?", assessmentId, userId,
  );
  if (!a || a.kind !== "cpd" || a.status !== "submitted" || !a.ref) return null;
  const s = await getSettings();
  await track(a.passed ? "cpd_passed" : "cpd_failed", { userId, props: { unit: a.ref, score: a.score } });
  if (!a.passed) {
    const st = await getMemberStatus(userId);
    return { recorded: false, counted: false, xp: 0, completedThisPeriod: st.cpdCompletedThisPeriod, required: st.cpdRequired, reinstated: false };
  }
  const report = parseJson<{ competencies?: { id: string; correct: number; total: number }[] }>(a.report_json, {});
  const comps = (report.competencies ?? []).map((c) => ({ id: c.id, correct: c.correct, total: c.total }));
  const at = a.submitted_at ?? Date.now();
  const existing = await first("SELECT id FROM cpd_completions WHERE user_id = ? AND assessment_id = ?", userId, assessmentId);
  const earlier = await first("SELECT id FROM cpd_completions WHERE user_id = ? AND unit_id = ? AND assessment_id <> ? AND completed_at <= ?", userId, a.ref, assessmentId, at);
  let recorded = false;
  if (!existing) {
    const r = await run(
      "INSERT OR IGNORE INTO cpd_completions (id, user_id, unit_id, assessment_id, score, competencies_json, completed_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      newId("cpd_"), userId, a.ref, assessmentId, a.score ?? 0, JSON.stringify(comps), at,
    );
    recorded = !!r.meta.changes;
  }
  const before = await getMemberStatus(userId);
  const periodKey = before.periodStart ? String(before.periodStart) : `y${new Date(at).getUTCFullYear()}`;
  const counted = recorded && !earlier;
  const xp = counted ? await awardXp(userId, "cpd", `${a.ref}:${periodKey}`, CPD_XP) : 0;
  const m = counted ? await maintainCertification(userId) : { actions: [] };
  if (counted) {
    await evaluateAchievements(userId);
    await audit(userId, "cpd.completed", a.ref, { assessmentId, score: a.score });
    if (!m.actions.length) await refreshProfileTier(userId);
  }
  const st = await getMemberStatus(userId);
  return { recorded, counted, xp, completedThisPeriod: st.cpdCompletedThisPeriod, required: s.cpd.unitsRequired, reinstated: m.actions.includes("reinstated") };
}

// ============================================================ dashboard view

export interface UnitProgress { best: number; last: number; passes: number; inPeriod: boolean; attempts: number }

export async function cpdDashboard(userId: string) {
  const s = await getSettings();
  const [units, completions, periods, attempts] = await Promise.all([
    enabledCpdUnits(),
    userCompletions(userId),
    periodHistory(userId),
    all<{ ref: string; n: number; best: number }>("SELECT ref, COUNT(*) AS n, MAX(score) AS best FROM assessments WHERE user_id = ? AND kind = 'cpd' AND status = 'submitted' GROUP BY ref", userId),
  ]);
  const status = await getMemberStatus(userId);
  const progress = new Map<string, UnitProgress>();
  for (const a of attempts) progress.set(a.ref, { best: a.best ?? 0, last: 0, passes: 0, inPeriod: false, attempts: a.n });
  for (const c of completions) {
    const p = progress.get(c.unit_id) ?? { best: c.score, last: 0, passes: 0, inPeriod: false, attempts: 1 };
    p.passes++;
    p.best = Math.max(p.best, c.score);
    p.last = Math.max(p.last, c.completed_at);
    progress.set(c.unit_id, p);
  }
  // A unit counts towards the period of its first pass only.
  const firstPass = new Map<string, number>();
  for (const c of completions) firstPass.set(c.unit_id, Math.min(firstPass.get(c.unit_id) ?? Infinity, c.completed_at));
  for (const [id, at] of firstPass) {
    const p = progress.get(id);
    if (p && status.periodStart && status.periodEnd && at >= status.periodStart && at < status.periodEnd) p.inPeriod = true;
  }
  // Recommendations: units not passed this period, ranked by the learner's weakest competencies,
  // then preferring categories not yet covered this period.
  const mastery = await masteryMap(userId).catch(() => []);
  const mOf = (id: string) => mastery.find((m) => m.id === id)?.mastery ?? 50;
  const coveredCats = new Set(units.filter((u) => progress.get(u.id)?.inPeriod).map((u) => u.category));
  const recommended = units
    .filter((u) => !progress.get(u.id)?.passes)
    .map((u) => ({ u, score: Math.min(...u.competencies.map(mOf)) - (coveredCats.has(u.category) ? 0 : 15) }))
    .sort((a, b) => a.score - b.score || a.u.id.localeCompare(b.u.id))
    .slice(0, 3)
    .map((x) => x.u);
  const weakest = [...mastery].filter((m) => m.mastery !== null).sort((a, b) => (a.mastery ?? 0) - (b.mastery ?? 0)).slice(0, 2);
  const categories = CPD_CATALOGUE.categories.map((c) => ({
    ...c,
    units: units.filter((u) => u.category === c.id),
    planned: CPD_CATALOGUE.units.filter((u) => u.category === c.id).length,
    passed: units.filter((u) => u.category === c.id && (progress.get(u.id)?.passes ?? 0) > 0).length,
  }));
  const totalMinutes = completions.reduce((acc, c) => acc + (units.find((u) => u.id === c.unit_id)?.estimatedMinutes ?? 0), 0);
  return {
    settings: s.cpd, status, units, categories, completions, periods, progress, recommended, weakest,
    distinctPassed: new Set(completions.map((c) => c.unit_id)).size,
    totalMinutes,
    plannedTotal: CPD_CATALOGUE.units.length,
    writtenTotal: cpdUnitIds().length,
  };
}

/** Rows for the CPD record (printable log and CSV). */
export async function cpdRecord(userId: string) {
  const [units, completions] = await Promise.all([cpdIndex(), userCompletions(userId)]);
  const byId = new Map(units.map((u) => [u.id, u]));
  return completions.map((c) => {
    const u = byId.get(c.unit_id);
    return {
      unit: c.unit_id, title: u?.title ?? c.unit_id, category: CPD_CATALOGUE.categories.find((x) => x.id === u?.category)?.label ?? "",
      minutes: u?.estimatedMinutes ?? 0, score: c.score, completedAt: c.completed_at,
      competencies: parseJson<{ id: string; correct: number; total: number }[]>(c.competencies_json, []),
    };
  });
}

// ============================================================ scheduled jobs

/**
 * Daily: backfill periods for holders without one, roll over or lapse ended periods,
 * reinstate lapsed members who now qualify, and send reminders before a period ends.
 */
export async function cpdJobs(now = Date.now()) {
  const s = await getSettings();
  const required = s.cpd.unitsRequired;
  // 1. Holders with no period on record (certified before CPD, or by older code paths).
  const missing = await all<{ user_id: string }>(
    `SELECT c.user_id FROM certificates c LEFT JOIN verifications v ON v.user_id = c.user_id
     WHERE c.status = 'valid' AND c.course_id = ? AND (v.user_id IS NULL OR v.valid_from IS NULL OR v.valid_until IS NULL) LIMIT 500`, COURSE_ID,
  );
  for (const m of missing) await ensurePeriod(m.user_id);

  // 2. Ended periods not yet processed, and lapsed members who may now qualify for reinstatement.
  const window = reinstatementWindow(now);
  const due = await all<{ user_id: string }>(
    `SELECT DISTINCT v.user_id FROM verifications v JOIN certificates c ON c.user_id = v.user_id AND c.status = 'valid'
     WHERE v.valid_until <= ? AND (
       NOT EXISTS (SELECT 1 FROM certification_periods p WHERE p.user_id = v.user_id AND p.starts_at = v.valid_from AND p.outcome = 'lapsed')
       OR (SELECT COUNT(*) FROM (SELECT MIN(completed_at) AS f FROM cpd_completions x WHERE x.user_id = v.user_id GROUP BY unit_id) WHERE f >= ?) >= ?
     ) LIMIT 1000`,
    now, window.start, required,
  );
  let renewed = 0, lapsed = 0, reinstated = 0;
  const errors: string[] = [];
  for (const d of due) {
    try {
      const r = await maintainCertification(d.user_id, now);
      renewed += r.actions.filter((a) => a === "renewed").length;
      lapsed += r.actions.filter((a) => a === "lapsed").length;
      reinstated += r.actions.filter((a) => a === "reinstated").length;
    } catch (e) { errors.push(`${d.user_id}: ${String(e).slice(0, 120)}`); }
  }

  // 3. Reminders for current periods whose requirement is not yet met.
  const horizon = Math.max(0, ...s.cpd.reminderDays) * DAY;
  const upcoming = await all<{ user_id: string; valid_from: number; valid_until: number; email: string; name: string }>(
    `SELECT v.user_id, v.valid_from, v.valid_until, u.email, u.name FROM verifications v
     JOIN users u ON u.id = v.user_id JOIN certificates c ON c.user_id = v.user_id AND c.status = 'valid'
     WHERE u.status = 'active' AND v.valid_until > ? AND v.valid_until <= ? LIMIT 2000`,
    now, now + horizon,
  );
  let reminded = 0;
  for (const r of upcoming) try {
    const n = (await first<{ n: number }>("SELECT COUNT(*) AS n FROM (SELECT MIN(completed_at) AS f FROM cpd_completions WHERE user_id = ? GROUP BY unit_id) WHERE f >= ? AND f < ?", r.user_id, r.valid_from, r.valid_until))?.n ?? 0;
    const d = reminderDue({ now, periodEnd: r.valid_until, reminderDays: s.cpd.reminderDays, met: n >= required });
    if (d === null) continue;
    if (!(await once(r.user_id, "cpd-reminder", `${r.valid_until}:${d}`))) continue;
    const st = await getMemberStatus(r.user_id);
    await sendEmail("cpd-reminder", r.email, {
      name: r.name, date: fmtDate(r.valid_until), count: n, required, remaining: required - n,
      membership: st.subscriptionActive ? "" : "Your membership is not currently active: renew it as well, because Active ALA Certified status needs both.",
    }, r.user_id);
    reminded++;
  } catch (e) { errors.push(`${r.user_id}: ${String(e).slice(0, 120)}`); }
  await (await import("./cron")).reportRowErrors("cpd", errors);
  return { backfilled: missing.length, checked: due.length, renewed, lapsed, reinstated, reminded };
}

// ============================================================ admin

export async function cpdAdminStats() {
  const s = await getSettings();
  const now = Date.now();
  const [units, off, perUnit, totals, due, lapsedRows, recent] = await Promise.all([
    cpdIndex(),
    disabledIds(),
    all<{ unit_id: string; n: number; avg: number; users: number }>("SELECT unit_id, COUNT(*) AS n, AVG(score) AS avg, COUNT(DISTINCT user_id) AS users FROM cpd_completions GROUP BY unit_id"),
    first<{ n: number; users: number; avg: number }>("SELECT COUNT(*) AS n, COUNT(DISTINCT user_id) AS users, AVG(score) AS avg FROM cpd_completions"),
    all<{ user_id: string; name: string; email: string; valid_from: number; valid_until: number; n: number }>(
      `SELECT v.user_id, u.name, u.email, v.valid_from, v.valid_until,
         (SELECT COUNT(*) FROM (SELECT MIN(x.completed_at) AS f FROM cpd_completions x WHERE x.user_id = v.user_id GROUP BY x.unit_id) WHERE f >= v.valid_from AND f < v.valid_until) AS n
       FROM verifications v JOIN users u ON u.id = v.user_id JOIN certificates c ON c.user_id = v.user_id AND c.status = 'valid'
       WHERE v.valid_until > ? AND v.valid_until <= ? ORDER BY v.valid_until LIMIT 200`,
      now, now + Math.max(90, ...s.cpd.reminderDays) * DAY,
    ),
    all<{ user_id: string; name: string; email: string; valid_until: number }>(
      `SELECT v.user_id, u.name, u.email, v.valid_until FROM verifications v JOIN users u ON u.id = v.user_id
       JOIN certificates c ON c.user_id = v.user_id AND c.status = 'valid' WHERE v.valid_until <= ? ORDER BY v.valid_until DESC LIMIT 200`, now,
    ),
    all<{ user_id: string; name: string; unit_id: string; score: number; completed_at: number }>(
      "SELECT x.user_id, u.name, x.unit_id, x.score, x.completed_at FROM cpd_completions x JOIN users u ON u.id = x.user_id ORDER BY x.completed_at DESC LIMIT 25",
    ),
  ]);
  const attempts = await all<{ ref: string; n: number; passed: number }>("SELECT ref, COUNT(*) AS n, SUM(passed) AS passed FROM assessments WHERE kind = 'cpd' AND status = 'submitted' GROUP BY ref");
  const unitRows = CPD_CATALOGUE.units.map((c) => {
    const u = units.find((x) => x.id === c.id);
    const st = perUnit.find((x) => x.unit_id === c.id);
    const at = attempts.find((x) => x.ref === c.id);
    return {
      id: c.id, title: c.title, category: c.category, written: !!u, disabled: off.has(c.id), questions: u?.questionCount ?? 0, minutes: u?.estimatedMinutes ?? 0,
      completions: st?.n ?? 0, users: st?.users ?? 0, avg: st?.avg ?? null, attempts: at?.n ?? 0, passRate: at?.n ? (at.passed ?? 0) / at.n : null,
    };
  });
  return { settings: s.cpd, units: unitRows, totals, due, lapsed: lapsedRows, recent };
}

// ============================================================ unit content (checks and activities)

/** A CPD unit viewed as a lesson, so the lesson player's check and activity marking can be reused. */
export function cpdAsLesson(u: CpdUnit): import("../content/types").Lesson {
  return { id: u.id, module: "cpd", number: 0, title: u.title, summary: u.summary, estimatedMinutes: u.estimatedMinutes, competency: u.competencies[0] ?? "profession", blocks: u.blocks };
}

/** Resolve a CPD unit for the check/activity endpoints, enforcing CPD access. */
export async function cpdLessonFor(user: { id: string; role?: string }, unitId: string): Promise<{ error: string; status: number } | { lesson: import("../content/types").Lesson }> {
  const unit = await getEnabledCpdUnit(unitId);
  if (!unit) return { error: "Unknown unit", status: 404 };
  if (!(await cpdAccess(user)).ok) return { error: "CPD units are available to certified members with an active membership.", status: 403 };
  return { lesson: cpdAsLesson(unit) };
}
