import { all, first, run } from "./db";
import { appUrl } from "./env";
import { getSettings } from "./settings";
import { sendEmail, type TemplateId } from "./email";
import { DAY_MS, fmtDate, fmtMoney } from "./time";
import { instalmentSchedule } from "../engine/pricing";
import { PRODUCT_NAMES, parseProduct, parsePayPlan } from "./payments";

/**
 * Conversion funnel: consented follow-up emails, abandoned-enrolment recovery, included
 * membership reminders (cron), and the acquisition report shown in the admin dashboard.
 * Every promotional email requires users.marketing_opt_in = 1 (checked again in sendEmail)
 * and is sent at most once per user and step (notifications_sent).
 */

async function once(userId: string, kind: string, ref: string): Promise<boolean> {
  const r = await run("INSERT OR IGNORE INTO notifications_sent (user_id, kind, ref, sent_at) VALUES (?, ?, ?, ?)", userId, kind, ref, Date.now());
  return (r.meta.changes ?? 0) > 0;
}

const FOLLOW_UPS: TemplateId[] = ["followup-recap", "followup-certification", "followup-complete"];

/**
 * Free-lesson follow-ups for registered users who completed the free lesson, consented to
 * marketing and have not enrolled. Step k is due followUpDays[k] days after completion; if a
 * run is missed, only the latest due step is sent (never a backlog). Stops on enrolment or opt-out.
 */
export async function freeLessonFollowUps(limit = 200) {
  const s = await getSettings();
  const days = [...s.funnel.followUpDays].slice(0, FOLLOW_UPS.length).sort((a, b) => a - b);
  if (!days.length) return { candidates: 0, sent: 0 };
  const t = Date.now();
  const oldest = t - (days[days.length - 1] + 14) * DAY_MS;
  const rows = await all<{ attempt: string; user_id: string; email: string; name: string; completed_at: number; score: number | null; xp: number }>(
    `SELECT f.id AS attempt, f.user_id, u.email, u.name, f.completed_at, f.score, f.xp
     FROM free_lesson_attempts f JOIN users u ON u.id = f.user_id
     WHERE f.completed_at IS NOT NULL AND f.completed_at > ? AND f.completed_at <= ?
       AND u.status = 'active' AND u.marketing_opt_in = 1
       AND NOT EXISTS (SELECT 1 FROM enrolments e WHERE e.user_id = u.id)
       -- The registered flow replaces these follow-ups for anyone it has reached.
       AND NOT EXISTS (SELECT 1 FROM notifications_sent n WHERE n.user_id = u.id AND n.kind = 'flow-registered')
     ORDER BY f.completed_at DESC LIMIT ?`,
    oldest, t - days[0] * DAY_MS, limit,
  );
  const money = (p: number) => fmtMoney(p, s.pricing.currency);
  const sched = instalmentSchedule(s.pricing.completePence, s.pricing.completeInstalments);
  const seen = new Set<string>();
  let sent = 0;
  for (const r of rows) {
    if (seen.has(r.user_id)) continue; // one sequence per person, from their latest completion
    seen.add(r.user_id);
    const elapsedDays = (t - r.completed_at) / DAY_MS;
    let k = -1;
    for (let i = 0; i < days.length; i++) if (elapsedDays >= days[i]) k = i;
    if (k < 0) continue;
    if (!(await once(r.user_id, "funnel-followup", String(k)))) continue;
    const res = await sendEmail(FOLLOW_UPS[k], r.email, {
      name: r.name,
      score: r.score === null || r.score === undefined ? "" : Math.round(r.score <= 1 ? r.score * 100 : r.score),
      xp: r.xp || "",
      complete: money(s.pricing.completePence), certification: money(s.pricing.certificationPence),
      instalments: s.pricing.completeInstalments, instalment: money(sched[sched.length - 1]), months: s.pricing.completeIncludedMonths,
      cpdUnits: s.cpd.unitsRequired,
    }, r.user_id);
    if (res.status !== "suppressed") sent++;
  }
  return { candidates: rows.length, sent };
}

/** One recovery email for an enrolment checkout left unfinished, with consent, if the person has not enrolled since. */
export async function abandonedCheckoutRecovery(limit = 200) {
  const s = await getSettings();
  const t = Date.now();
  const cutoff = t - s.funnel.abandonedCheckoutHours * 3_600_000;
  const rows = await all<{ id: string; user_id: string; product: string; payment_plan: string; email: string; name: string }>(
    `SELECT c.id, c.user_id, c.product, c.payment_plan, u.email, u.name
     FROM checkout_attempts c JOIN users u ON u.id = c.user_id
     WHERE c.completed_at IS NULL AND c.recovery_sent_at IS NULL AND c.created_at <= ? AND c.created_at > ?
       AND c.product IN ('certification','complete')
       AND u.status = 'active' AND u.marketing_opt_in = 1
       AND NOT EXISTS (SELECT 1 FROM enrolments e WHERE e.user_id = c.user_id AND e.status = 'active')
       AND NOT EXISTS (SELECT 1 FROM checkout_attempts c2 WHERE c2.user_id = c.user_id AND c2.created_at > c.created_at)
     ORDER BY c.created_at DESC LIMIT ?`,
    cutoff, t - 14 * DAY_MS, limit,
  );
  let sent = 0;
  for (const r of rows) {
    await run("UPDATE checkout_attempts SET recovery_sent_at = ? WHERE user_id = ? AND completed_at IS NULL AND recovery_sent_at IS NULL", t, r.user_id);
    if (!(await once(r.user_id, "checkout-recovery", "enrolment"))) continue; // only ever one
    const product = parseProduct(r.product) ?? "certification";
    const plan = parsePayPlan(r.payment_plan) ?? "upfront";
    const res = await sendEmail("checkout-recovery", r.email, { name: r.name, product: PRODUCT_NAMES[product], url: appUrl(`/checkout/enrol?product=${product}&plan=${plan}`) }, r.user_id);
    if (res.status !== "suppressed") sent++;
  }
  return { candidates: rows.length, sent };
}

/** Service reminders 30 and 7 days before ALA Complete's included membership ends (no consent needed: it concerns the member's own status). */
export async function includedMembershipReminders(limit = 300) {
  const s = await getSettings();
  const t = Date.now();
  const rows = await all<{ user_id: string; end: number; email: string; name: string }>(
    `SELECT s.user_id, s.current_period_end AS end, u.email, u.name FROM subscriptions s JOIN users u ON u.id = s.user_id
     WHERE s.plan = 'included' AND s.status = 'active' AND s.current_period_end > ? AND s.current_period_end <= ? AND u.status = 'active'
       AND NOT EXISTS (SELECT 1 FROM subscriptions p WHERE p.user_id = s.user_id AND p.plan != 'included' AND p.status IN ('active','trialing') AND p.cancel_at_period_end = 0)
     LIMIT ?`,
    t, t + 30 * DAY_MS, limit,
  );
  let sent = 0;
  for (const r of rows) {
    const daysLeft = Math.ceil((r.end - t) / DAY_MS);
    const step = daysLeft <= 7 ? 7 : 30;
    if (!(await once(r.user_id, "included-ending", `${r.end}:${step}`))) continue;
    await sendEmail("included-ending", r.email, {
      name: r.name, date: fmtDate(r.end), days: daysLeft,
      monthly: fmtMoney(s.pricing.monthlyPence, s.pricing.currency), annual: fmtMoney(s.pricing.annualPence, s.pricing.currency),
    }, r.user_id);
    sent++;
  }
  return { candidates: rows.length, sent };
}

/** Cron entry point. */
export async function funnelJobs() {
  return {
    // First, so its step takes the day's single promotional slot (see flows.ts).
    registeredFlow: await (await import("./flows")).registeredFlow(),
    followUps: await freeLessonFollowUps(),
    recovery: await abandonedCheckoutRecovery(),
    included: await includedMembershipReminders(),
    campaigns: await (await import("./campaigns")).campaignFollowUps(),
  };
}

// ---------------------------------------------------------------- acquisition report (admin)

export interface FunnelStep { key: string; label: string; n: number; hint: string }

/**
 * Acquisition funnel for a period. Each step counts distinct people (signed-in user id, else
 * the visitor id) who did that thing in the period, so the steps are period activity rather
 * than a strict cohort: anonymous visitor ids rotate daily without analytics consent.
 */
export async function acquisitionReport(fromDay: string, toDay: string, fromTs: number, toTs: number) {
  const ev = await all<{ name: string; people: number; n: number }>(
    `SELECT name, COUNT(DISTINCT COALESCE(user_id, visitor)) AS people, COUNT(*) AS n FROM analytics_events
     WHERE day >= ? AND day <= ? AND name IN ('free_lesson_start','free_exercise_complete','free_lesson_complete','free_lesson_claimed','register','pricing_view','checkout_start','purchase','instalment_paid')
     GROUP BY name`,
    fromDay, toDay,
  );
  const e = (name: string) => ev.find((x) => x.name === name)?.people ?? 0;
  const [visitors, checkouts, purchases, revenue, byProduct, attemptsByPlan, abandoned, enrolByPlan] = await Promise.all([
    first<{ n: number }>("SELECT COUNT(DISTINCT visitor) AS n FROM analytics_events WHERE name = 'pageview' AND day >= ? AND day <= ? AND visitor IS NOT NULL", fromDay, toDay),
    first<{ n: number }>("SELECT COUNT(DISTINCT user_id) AS n FROM checkout_attempts WHERE product IN ('certification','complete') AND created_at >= ? AND created_at < ?", fromTs, toTs),
    first<{ n: number }>(
      `SELECT COUNT(DISTINCT user_id) AS n FROM payments WHERE kind = 'enrolment' AND created_at >= ? AND created_at < ?
       AND status != 'failed' AND provider IN ('stripe','mock') AND provider_ref NOT LIKE 'dev%' AND provider_ref NOT LIKE 'sample%'`,
      fromTs, toTs,
    ),
    first<{ gross: number; refunds: number }>(
      "SELECT COALESCE(SUM(amount_pence),0) AS gross, COALESCE(SUM(refunded_pence),0) AS refunds FROM payments WHERE created_at >= ? AND created_at < ? AND status IN ('paid','refunded','partially_refunded','disputed')",
      fromTs, toTs,
    ),
    all<{ product: string; n: number; net: number }>(
      `SELECT CASE WHEN p.kind = 'subscription' THEN 'membership' ELSE COALESCE(e.product, 'certification') END AS product,
              COUNT(*) AS n, COALESCE(SUM(p.amount_pence - p.refunded_pence),0) AS net
       FROM payments p LEFT JOIN enrolments e ON e.user_id = p.user_id AND p.kind IN ('enrolment','instalment')
       WHERE p.created_at >= ? AND p.created_at < ? AND p.status IN ('paid','refunded','partially_refunded','disputed')
       GROUP BY 1 ORDER BY net DESC`,
      fromTs, toTs,
    ),
    all<{ product: string; payment_plan: string; n: number }>(
      "SELECT product, payment_plan, COUNT(*) AS n FROM checkout_attempts WHERE created_at >= ? AND created_at < ? AND product IN ('certification','complete') GROUP BY product, payment_plan",
      fromTs, toTs,
    ),
    first<{ open: number; abandoned: number; recovered: number; emailed: number; completed: number }>(
      `SELECT COUNT(*) AS open,
              COALESCE(SUM(CASE WHEN completed_at IS NULL AND created_at < ? THEN 1 ELSE 0 END),0) AS abandoned,
              COALESCE(SUM(CASE WHEN recovery_sent_at IS NOT NULL THEN 1 ELSE 0 END),0) AS emailed,
              COALESCE(SUM(CASE WHEN recovery_sent_at IS NOT NULL AND completed_at IS NOT NULL AND completed_at > recovery_sent_at THEN 1 ELSE 0 END),0) AS recovered,
              COALESCE(SUM(CASE WHEN completed_at IS NOT NULL THEN 1 ELSE 0 END),0) AS completed
       FROM checkout_attempts WHERE created_at >= ? AND created_at < ? AND product IN ('certification','complete')`,
      Date.now() - 3_600_000, fromTs, toTs,
    ),
    all<{ product: string; payment_plan: string; n: number }>(
      `SELECT product, payment_plan, COUNT(*) AS n FROM enrolments WHERE created_at >= ? AND created_at < ?
       AND source IN ('stripe','mock') AND provider_ref NOT LIKE 'dev%' AND provider_ref NOT LIKE 'sample%' GROUP BY product, payment_plan`,
      fromTs, toTs,
    ),
  ]);
  const steps: FunnelStep[] = [
    { key: "visitors", label: "Distinct visitors", n: visitors?.n ?? 0, hint: "Distinct visitor ids with a pageview" },
    { key: "free_lesson_start", label: "Free lesson starts", n: e("free_lesson_start"), hint: "free_lesson_start" },
    { key: "free_exercise_complete", label: "Exercises completed", n: e("free_exercise_complete"), hint: "People completing at least one free-lesson exercise" },
    { key: "free_lesson_complete", label: "Free lesson completions", n: e("free_lesson_complete"), hint: "free_lesson_complete" },
    { key: "register", label: "Registrations", n: e("register"), hint: "Accounts created" },
    { key: "pricing_view", label: "Pricing page visits", n: e("pricing_view"), hint: "pricing_view" },
    { key: "checkout_start", label: "Checkout starts", n: checkouts?.n ?? 0, hint: "People starting an enrolment checkout" },
    { key: "purchase", label: "Purchases", n: purchases?.n ?? 0, hint: "Paid enrolments (first payment)" },
  ];
  const netRevenue = (revenue?.gross ?? 0) - (revenue?.refunds ?? 0);
  const v = visitors?.n ?? 0;
  return {
    steps,
    events: ev,
    netRevenuePence: netRevenue,
    refundsPence: revenue?.refunds ?? 0,
    revenuePerVisitorPence: v ? netRevenue / v : 0,
    byProduct,
    attemptsByPlan,
    enrolByPlan,
    checkouts: abandoned ?? { open: 0, abandoned: 0, recovered: 0, emailed: 0, completed: 0 },
  };
}
