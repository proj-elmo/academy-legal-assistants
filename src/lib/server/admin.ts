import type { APIContext } from "astro";
import { all, first, run } from "./db";
import { getSettings, type Settings } from "./settings";
import { COURSE_ID } from "./status";
import { refreshProfileTier } from "./directory";
import { audit } from "./security";
import { londonDay, addDaysToDay, DAY_MS } from "./time";
import { newId } from "./crypto";
import { MODULES } from "../content";
import { flash } from "../web/http";

/**
 * Operations dashboard: read models (KPIs, funnel, analytics) and admin mutations.
 * Everything is computed from first-party data in D1. Mutations always write audit().
 */

// ------------------------------------------------------------------ helpers

/** Redirect back to an /admin page after a form POST, with a flash message. */
export function backTo(ctx: APIContext, body: Record<string, any>, message: string, kind: "ok" | "bad" | "info" = "ok", fallback = "/admin") {
  flash(ctx, message, kind);
  const b = typeof body._back === "string" ? body._back : "";
  const dest = b.startsWith("/admin") && !b.startsWith("//") && !b.includes("\\") ? b : fallback;
  return ctx.redirect(dest, 303);
}

export const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 1000) / 10 : 0);
export const num = (n: number) => new Intl.NumberFormat("en-GB").format(n);

export function dayRange(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to && out.length < 800; d = addDaysToDay(d, 1)) out.push(d);
  return out;
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
/** Parse ?from=&to= (YYYY-MM-DD, Europe/London days) with a default window. */
export function parseRange(url: URL, defaultDays = 30): { from: string; to: string; fromTs: number; toTs: number } {
  const today = londonDay();
  let to = url.searchParams.get("to") ?? "";
  let from = url.searchParams.get("from") ?? "";
  if (!DAY_RE.test(to) || to > today) to = today;
  if (!DAY_RE.test(from) || from > to) from = addDaysToDay(to, -(defaultDays - 1));
  if (dayRange(from, to).length >= 800) from = addDaysToDay(to, -799);
  return { from, to, fromTs: londonMidnight(from), toTs: londonMidnight(addDaysToDay(to, 1)) };
}

async function count(sql: string, ...p: unknown[]): Promise<number> {
  return (await first<{ n: number }>(sql, ...p))?.n ?? 0;
}

// ------------------------------------------------------------------ KPIs

export interface PeriodKpis { registrations: number; enrolments: number; revenuePence: number; refundsPence: number; certificates: number; examsTaken: number; examsPassed: number; cancellations: number }

export async function periodKpis(since: number): Promise<PeriodKpis> {
  const [registrations, enrolments, rev, certificates, exams, cancellations] = await Promise.all([
    count("SELECT COUNT(*) AS n FROM users WHERE created_at >= ?", since),
    count("SELECT COUNT(*) AS n FROM enrolments WHERE created_at >= ? AND status = 'active'", since),
    first<{ gross: number; refunds: number }>("SELECT COALESCE(SUM(amount_pence),0) AS gross, COALESCE(SUM(refunded_pence),0) AS refunds FROM payments WHERE created_at >= ? AND status IN ('paid','refunded','partially_refunded','disputed')", since),
    count("SELECT COUNT(*) AS n FROM certificates WHERE issued_at >= ?", since),
    first<{ n: number; p: number }>("SELECT COUNT(*) AS n, COALESCE(SUM(CASE WHEN passed = 1 THEN 1 ELSE 0 END),0) AS p FROM assessments WHERE kind = 'exam' AND status = 'submitted' AND submitted_at >= ?", since),
    count("SELECT COUNT(*) AS n FROM subscriptions WHERE canceled_at IS NOT NULL AND canceled_at >= ?", since),
  ]);
  return {
    registrations, enrolments, revenuePence: (rev?.gross ?? 0) - (rev?.refunds ?? 0), refundsPence: rev?.refunds ?? 0, certificates,
    examsTaken: exams?.n ?? 0, examsPassed: exams?.p ?? 0, cancellations,
  };
}

const ACTIVE_SUB = "status IN ('active','trialing','past_due')";

/**
 * Memberships that count as recurring revenue: active ones with a membership payment taken through
 * Stripe ("mock" is its local stand-in). Included (prepaid with ALA Complete) and recorded offline
 * memberships have no such payment and are left out. Each counts at its latest payment, net of
 * refunds, per month.
 */
const PAID_MEMBERSHIP = `plan NOT IN ('included','offline') AND (provider_sub_id IS NULL OR provider_sub_id NOT LIKE 'offline_%')
  AND EXISTS (SELECT 1 FROM payments p WHERE p.user_id = subscriptions.user_id AND p.kind = 'subscription' AND p.provider IN ('stripe','mock') AND p.status != 'failed')`;

export async function subscriptionKpis(s: Settings) {
  const subs = await all<{ plan: string; net_pence: number }>(
    `SELECT plan, (SELECT p.amount_pence - p.refunded_pence FROM payments p WHERE p.user_id = subscriptions.user_id AND p.kind = 'subscription'
        AND p.provider IN ('stripe','mock') AND p.status != 'failed' ORDER BY p.created_at DESC LIMIT 1) AS net_pence
     FROM subscriptions WHERE ${ACTIVE_SUB} AND ${PAID_MEMBERSHIP}`,
  );
  let mrr = 0;
  for (const r of subs) {
    const amt = Math.max(0, r.net_pence ?? 0);
    mrr += r.plan === "annual" ? amt / 12 : amt;
  }
  const start = Date.now() - 30 * DAY_MS;
  const activeAtStart = await count(`SELECT COUNT(*) AS n FROM subscriptions WHERE created_at < ? AND (canceled_at IS NULL OR canceled_at >= ?) AND status != 'incomplete' AND ${PAID_MEMBERSHIP}`, start, start);
  const cancelled30 = await count(`SELECT COUNT(*) AS n FROM subscriptions WHERE canceled_at IS NOT NULL AND canceled_at >= ? AND ${PAID_MEMBERSHIP}`, start);
  const churn = activeAtStart > 0 ? cancelled30 / activeAtStart : null;
  const arpu = subs.length ? mrr / subs.length : 0;
  // Realised revenue per paying customer (net of refunds) — a floor for lifetime value.
  const paid = await first<{ net: number; customers: number }>(
    "SELECT COALESCE(SUM(amount_pence - refunded_pence),0) AS net, COUNT(DISTINCT user_id) AS customers FROM payments WHERE status IN ('paid','partially_refunded','disputed','refunded')",
  );
  const realisedLtv = paid && paid.customers ? paid.net / paid.customers : 0;
  // Projected: certification price + subscription ARPU / monthly churn (only when churn is measurable).
  const projectedLtv = churn && churn > 0 ? s.pricing.certificationPence + arpu / churn : null;
  return { mrrPence: Math.round(mrr), activeSubscribers: subs.length, activeAtStart, cancelled30, churn, arpuPence: Math.round(arpu), realisedLtvPence: Math.round(realisedLtv), projectedLtvPence: projectedLtv === null ? null : Math.round(projectedLtv) };
}

export async function operationalCounts(s: Settings) {
  const [openAlerts, openSupport, dataRequests, newEnquiries, emailsToday] = await Promise.all([
    count("SELECT COUNT(*) AS n FROM alerts WHERE acknowledged_at IS NULL"),
    count("SELECT COUNT(*) AS n FROM support_requests WHERE status NOT IN ('resolved','closed')"),
    count("SELECT COUNT(*) AS n FROM support_requests WHERE category = 'data-request' AND status NOT IN ('resolved','closed')"),
    count("SELECT COUNT(*) AS n FROM enquiries WHERE status = 'new'"),
    first<{ value: number }>("SELECT value FROM usage_counters WHERE day = ? AND metric = 'emails'", londonDay()),
  ]);
  return { openAlerts, openSupport, dataRequests, newEnquiries, emailsToday: emailsToday?.value ?? 0, emailCap: s.limits.emailsPerDay };
}

/** Daily series for charts: registrations, enrolments, net revenue, distinct visitors. */
export async function dailySeries(from: string, to: string) {
  const days = dayRange(from, to);
  const fromTs = Date.parse(`${from}T00:00:00Z`) - 3_600_000;
  const [regs, enr, pay, vis] = await Promise.all([
    all<{ created_at: number }>("SELECT created_at FROM users WHERE created_at >= ?", fromTs),
    all<{ created_at: number }>("SELECT created_at FROM enrolments WHERE created_at >= ? AND status = 'active'", fromTs),
    all<{ created_at: number; net: number }>("SELECT created_at, amount_pence - refunded_pence AS net FROM payments WHERE created_at >= ? AND status IN ('paid','partially_refunded','disputed','refunded')", fromTs),
    all<{ day: string; v: number; pv: number }>("SELECT day, COUNT(DISTINCT visitor) AS v, COUNT(*) AS pv FROM analytics_events WHERE name = 'pageview' AND day >= ? AND day <= ? GROUP BY day", from, to),
  ]);
  const bucket = <T>(rows: T[], ts: (r: T) => number, val: (r: T) => number = () => 1) => {
    const m = new Map<string, number>();
    for (const r of rows) { const d = londonDay(ts(r)); m.set(d, (m.get(d) ?? 0) + val(r)); }
    return days.map((d) => m.get(d) ?? 0);
  };
  const vm = new Map(vis.map((r) => [r.day, r]));
  return {
    days,
    registrations: bucket(regs, (r) => r.created_at),
    enrolments: bucket(enr, (r) => r.created_at),
    revenuePence: bucket(pay, (r) => r.created_at, (r) => r.net),
    visitors: days.map((d) => vm.get(d)?.v ?? 0),
    pageviews: days.map((d) => vm.get(d)?.pv ?? 0),
  };
}

/**
 * Funnel. Visitors are distinct (daily-hashed or consented) pageview visitors in range;
 * every later stage is the cohort of users who registered in range and reached that stage.
 */
export async function funnel(fromTs: number, toTs: number, fromDay: string, toDay: string) {
  const m1 = MODULES[0]?.id ?? "";
  const visitors = await count(
    "SELECT COUNT(*) AS n FROM (SELECT DISTINCT day, visitor FROM analytics_events WHERE name = 'pageview' AND day >= ? AND day <= ? AND visitor IS NOT NULL)",
    fromDay, toDay,
  );
  const cohort = "SELECT id FROM users WHERE created_at >= ? AND created_at < ? AND role != 'admin'";
  const [registered, enrolled, firstLesson, module1, examPassed, certified, active] = await Promise.all([
    count(`SELECT COUNT(*) AS n FROM (${cohort})`, fromTs, toTs),
    count(`SELECT COUNT(DISTINCT user_id) AS n FROM enrolments WHERE status = 'active' AND user_id IN (${cohort})`, fromTs, toTs),
    count(`SELECT COUNT(DISTINCT user_id) AS n FROM lesson_progress WHERE user_id IN (${cohort})`, fromTs, toTs),
    count(`SELECT COUNT(DISTINCT user_id) AS n FROM assessments WHERE kind = 'module' AND ref = ? AND passed = 1 AND user_id IN (${cohort})`, m1, fromTs, toTs),
    count(`SELECT COUNT(DISTINCT user_id) AS n FROM assessments WHERE kind = 'exam' AND passed = 1 AND user_id IN (${cohort})`, fromTs, toTs),
    count(`SELECT COUNT(DISTINCT user_id) AS n FROM certificates WHERE status = 'valid' AND user_id IN (${cohort})`, fromTs, toTs),
    count(`SELECT COUNT(DISTINCT user_id) AS n FROM profiles WHERE tier = 'active' AND user_id IN (${cohort})`, fromTs, toTs),
  ]);
  return [
    { label: "Visitors", n: visitors },
    { label: "Registered", n: registered },
    { label: "Enrolled", n: enrolled },
    { label: "First lesson", n: firstLesson },
    { label: "Module 1 passed", n: module1 },
    { label: "Exam passed", n: examPassed },
    { label: "Certified", n: certified },
    { label: "Active verified", n: active },
  ];
}

// ------------------------------------------------------------------ users

export interface UserFilter { q?: string; role?: string; enrolled?: string; certified?: string; active?: string; status?: string; page?: number }

export async function searchUsers(f: UserFilter, pageSize = 50) {
  const where: string[] = ["1=1"];
  const p: unknown[] = [];
  if (f.q) { where.push("(u.email LIKE ? OR u.name LIKE ? OR u.id = ?)"); p.push(`%${f.q}%`, `%${f.q}%`, f.q); }
  if (f.role === "admin" || f.role === "user") { where.push("u.role = ?"); p.push(f.role); }
  if (f.status && ["active", "suspended", "deleted"].includes(f.status)) { where.push("u.status = ?"); p.push(f.status); }
  if (f.enrolled === "yes") where.push("e.status = 'active'");
  if (f.enrolled === "no") where.push("(e.status IS NULL OR e.status != 'active')");
  if (f.certified === "yes") where.push("c.status = 'valid'");
  if (f.certified === "no") where.push("(c.status IS NULL OR c.status != 'valid')");
  if (f.active === "yes") where.push("pr.tier = 'active'");
  if (f.active === "no") where.push("(pr.tier IS NULL OR pr.tier != 'active')");
  const from = `FROM users u
    LEFT JOIN enrolments e ON e.user_id = u.id AND e.course_id = '${COURSE_ID}'
    LEFT JOIN certificates c ON c.user_id = u.id AND c.course_id = '${COURSE_ID}'
    LEFT JOIN profiles pr ON pr.user_id = u.id
    WHERE ${where.join(" AND ")}`;
  const total = await count(`SELECT COUNT(*) AS n ${from}`, ...p);
  const page = Math.max(1, f.page ?? 1);
  const rows = await all<{ id: string; email: string; name: string; role: string; status: string; created_at: number; last_login_at: number | null; enr: string | null; cert: string | null; credential_id: string | null; tier: string | null }>(
    `SELECT u.id, u.email, u.name, u.role, u.status, u.created_at, u.last_login_at, e.status AS enr, c.status AS cert, c.credential_id, pr.tier ${from} ORDER BY u.created_at DESC LIMIT ? OFFSET ?`,
    ...p, pageSize, (page - 1) * pageSize,
  );
  return { total, page, pages: Math.max(1, Math.ceil(total / pageSize)), rows };
}

// ------------------------------------------------------------------ mutations

type Actor = { id: string };

export async function setUserStatus(actor: Actor, userId: string, status: "active" | "suspended", req: Request) {
  if (userId === actor.id) throw new Error("You cannot change your own account status.");
  const r = await run("UPDATE users SET status = ? WHERE id = ? AND status != 'deleted'", status, userId);
  if (!r.meta.changes) throw new Error("User not found or deleted.");
  if (status === "suspended") await run("DELETE FROM sessions WHERE user_id = ?", userId);
  await audit(actor.id, status === "suspended" ? "admin.user_suspend" : "admin.user_reactivate", userId, undefined, req);
}

export async function setUserRole(actor: Actor, userId: string, role: string, req: Request) {
  if (role !== "admin" && role !== "user") throw new Error("Unknown role.");
  if (userId === actor.id) throw new Error("You cannot change your own role.");
  const r = await run("UPDATE users SET role = ? WHERE id = ?", role, userId);
  if (!r.meta.changes) throw new Error("User not found.");
  await audit(actor.id, "admin.user_role", userId, { role }, req);
}

export async function grantEnrolment(actor: Actor, userId: string, note: string, req: Request) {
  const u = await first("SELECT id FROM users WHERE id = ?", userId);
  if (!u) throw new Error("User not found.");
  const t = Date.now();
  await run(
    `INSERT INTO enrolments (id, user_id, course_id, status, source, amount_pence, currency, created_at, updated_at)
     VALUES (?, ?, ?, 'active', 'admin', 0, 'gbp', ?, ?)
     ON CONFLICT(user_id, course_id) DO UPDATE SET status = 'active', updated_at = excluded.updated_at`,
    newId("enr_"), userId, COURSE_ID, t, t,
  );
  await audit(actor.id, "admin.enrolment_grant", userId, { note: note || null }, req);
}

export async function setCertificateStatus(actor: Actor, credentialId: string, status: "valid" | "revoked", reason: string, req: Request) {
  const c = await first<{ user_id: string; status: string }>("SELECT user_id, status FROM certificates WHERE credential_id = ?", credentialId);
  if (!c) throw new Error("Certificate not found.");
  if (status === "revoked") {
    if (!reason) throw new Error("A reason is required to revoke a certificate.");
    await run("UPDATE certificates SET status = 'revoked', revoked_at = ?, revoked_reason = ? WHERE credential_id = ?", Date.now(), reason, credentialId);
  } else {
    await run("UPDATE certificates SET status = 'valid', revoked_at = NULL, revoked_reason = NULL WHERE credential_id = ?", credentialId);
  }
  await refreshProfileTier(c.user_id);
  await audit(actor.id, status === "revoked" ? "admin.certificate_revoke" : "admin.certificate_reinstate", credentialId, { userId: c.user_id, reason: reason || null }, req);
}

export async function setAccommodation(actor: Actor, userId: string, multiplier: number, note: string, req: Request) {
  if (!Number.isFinite(multiplier) || multiplier < 1 || multiplier > 3) throw new Error("Multiplier must be between 1 and 3.");
  const r = await run("UPDATE users SET exam_time_multiplier = ?, accommodation_note = ? WHERE id = ?", Math.round(multiplier * 100) / 100, note || null, userId);
  if (!r.meta.changes) throw new Error("User not found.");
  await audit(actor.id, "admin.accommodation", userId, { multiplier, note: note || null }, req);
}

/** Read by examEligibility(): a reset newer than the last failed attempt waives the waiting period. */
export async function resetExamCooldown(actor: Actor, userId: string, req: Request) {
  const u = await first("SELECT id FROM users WHERE id = ?", userId);
  if (!u) throw new Error("User not found.");
  await audit(actor.id, "admin.exam_cooldown_reset", userId, undefined, req);
}

// ------------------------------------------------------------------ settings validation

export class Invalid extends Error {}

export function intIn(v: unknown, label: string, min: number, max: number): number {
  const n = Number(v);
  if (v === "" || v === undefined || v === null || !Number.isFinite(n) || !Number.isInteger(n) || n < min || n > max) throw new Invalid(`${label} must be a whole number between ${min} and ${max}.`);
  return n;
}

/** £ string → pence (integer). */
export function poundsToPence(v: unknown, label: string, min = 0, max = 100_000): number {
  const s = String(v ?? "").trim().replace(/^£/, "").replace(/,/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) throw new Invalid(`${label} must be an amount in pounds, e.g. 149.00.`);
  const pence = Math.round(Number(s) * 100);
  if (pence < min * 100 || pence > max * 100) throw new Invalid(`${label} must be between £${min} and £${max}.`);
  return pence;
}

export const penceToPounds = (p: number) => (p / 100).toFixed(2);

export function str(v: unknown, label: string, max: number, required = false): string {
  const s = String(v ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim();
  if (required && !s) throw new Invalid(`${label} is required.`);
  if (s.length > max) throw new Invalid(`${label} must be at most ${max} characters.`);
  return s;
}

export const asList = (v: unknown): string[] => (v === undefined || v === null ? [] : Array.isArray(v) ? v.map(String) : [String(v)]);

/** Timestamp of the most recent midnight in Europe/London (to the nearest 15 minutes). */
export function londonMidnight(day = londonDay()): number {
  let ts = Date.parse(`${day}T00:00:00Z`) - 3_600_000;
  while (londonDay(ts) !== day) ts += 900_000;
  return ts;
}

// ------------------------------------------------------------------ email previews

/** Representative sample data covering every placeholder the templates use. */
export const EMAIL_SAMPLE: Record<string, string | number> = {
  listed: "yes", full: "yes", what: "enrolment",
  name: "Alex Example", url: "https://example.com/sample-link", purpose: "login", credential: "ALA-2026-ABCD-EFGH", date: "16 December 2027",
  amount: "£149.00", total: "£179.00", product: "ALA Complete", schedule: "", includedMonths: 12, n: 2, of: 3, final: "", complete: "£179.00", days: 30,
  monthly: "£9.99", annual: "£99.00", certification: "£149.00", instalments: 3, instalment: "£59.66", months: 12, cpdUnits: 4, xp: 120, startsOn: "",
  category: "general", email: "alex@example.com", excerpt: "I would like to know whether the programme suits someone moving from a PA role into a conveyancing team.", com: "", contact: "alex@example.com", from: "Sam Sample", message: "Thank you for your enquiry. I would be happy to discuss.",
  needsRevalidation: "", next: "Module 2 — Working within a law firm", org: "Example LLP", pass: 75, passed: "yes", plan: "annual", reason: "Your membership payment did not complete.",
  ref: "SR-SAMPLE", requirement: "Temporary cover for a conveyancing team", retake: "", score: 82, title: "Final examination", to: "Alex Example", until: "16 January 2027", validUntil: "16 December 2027",
  count: 2, required: 4, remaining: 2, membership: "",
  minutes: 12, partner: "", done: 2, exercises: 5,
};

export function applyEmailOverride(r: { subject: string; html: string; text: string }, ov: { subject?: string; intro?: string } | undefined, esc: (s: string) => string) {
  const out = { ...r };
  if (ov?.subject) out.subject = ov.subject;
  if (ov?.intro) {
    out.html = out.html.replace(/(<h1[^>]*>.*?<\/h1>)/, `$1<p style="margin:0 0 16px;font:16px/1.6 'Gill Sans Nova','Gill Sans','Gill Sans MT',Helvetica,Arial,sans-serif;color:#1C2321">${esc(ov.intro)}</p>`);
    out.text = ov.intro + "\n\n" + out.text;
  }
  return out;
}
