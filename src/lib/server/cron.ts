/**
 * Scheduled operations. Runs once a day from the Worker `scheduled` handler (and can be
 * triggered manually from POST /api/cron with the CRON_SECRET bearer token).
 * Each job is independent: one failure raises an alert but does not stop the others.
 */
import { all, first, run } from "./db";
import { adminEmails, getEnv } from "./env";
import { getSettings } from "./settings";
import { sendEmail } from "./email";
import { raiseAlert, audit } from "./security";
import { refreshProfileTier } from "./directory";
import { reconcileSubscriptions } from "./payments";
import { fmtDate, londonDay, addDaysToDay, weekStart, DAY_MS } from "./time";
import { recommendations } from "./learning";

type JobResult = { job: string; ok: boolean; detail?: unknown; ms: number };

async function once(userId: string, kind: string, ref: string): Promise<boolean> {
  const r = await run("INSERT OR IGNORE INTO notifications_sent (user_id, kind, ref, sent_at) VALUES (?, ?, ?, ?)", userId, kind, ref, Date.now());
  return (r.meta.changes ?? 0) > 0;
}

export async function cleanup() {
  const t = Date.now();
  const s = await getSettings();
  const res = await Promise.all([
    run("DELETE FROM login_tokens WHERE expires_at < ?", t - DAY_MS),
    run("DELETE FROM sessions WHERE expires_at < ?", t),
    run("DELETE FROM rate_limits WHERE window_start < ?", t - 2 * DAY_MS),
    run("DELETE FROM analytics_events WHERE ts < ?", t - s.limits.analyticsRetentionDays * DAY_MS),
    // Keep outbox metadata for audit but drop bodies after 90 days (they can contain personal data).
    run("UPDATE email_outbox SET html = '', text = '' WHERE created_at < ? AND html != ''", t - 90 * DAY_MS),
    run("UPDATE enquiries SET message = '[removed after retention period]', email = 'removed', phone = NULL WHERE created_at < ? AND email != 'removed'", t - 730 * DAY_MS),
    run("DELETE FROM usage_counters WHERE day != 'cron' AND day < ?", addDaysToDay(londonDay(), -400)),
  ]);
  return res.map((r) => r.meta.changes ?? 0);
}

/** Invite to revalidate, remind, and lapse expired verifications. */
export async function revalidationJobs() {
  const s = await getSettings();
  const t = Date.now();
  const windowEnd = t + s.revalidation.windowDays * DAY_MS;
  const rows = await all<{ user_id: string; valid_until: number; email: string; name: string }>(
    `SELECT v.user_id, v.valid_until, u.email, u.name FROM verifications v JOIN users u ON u.id = v.user_id
     WHERE u.status = 'active' AND v.valid_until IS NOT NULL AND v.valid_until < ? AND v.valid_until > ?`,
    windowEnd, t - 60 * DAY_MS,
  );
  let invited = 0, reminded = 0, lapsed = 0;
  for (const r of rows) {
    const ref = String(r.valid_until);
    const date = fmtDate(r.valid_until);
    if (r.valid_until > t) {
      const st = await refreshProfileTier(r.user_id);
      if (!st.subscriptionActive) continue; // revalidation only applies to Active Verification members
      if (await once(r.user_id, "revalidation-invite", ref)) { await sendEmail("revalidation-invite", r.email, { name: r.name, date }, r.user_id); invited++; }
      else if (r.valid_until - t < 7 * DAY_MS && (await once(r.user_id, "renewal-reminder", ref))) { await sendEmail("renewal-reminder", r.email, { name: r.name, date }, r.user_id); reminded++; }
    } else {
      const st = await refreshProfileTier(r.user_id);
      if (st.subscriptionActive && (await once(r.user_id, "verification-expired", ref))) {
        await sendEmail("verification-expired", r.email, { name: r.name, reason: "Your annual revalidation was not completed before the expiry date. Complete it at any time to restore the badge." }, r.user_id);
        lapsed++;
      }
    }
  }
  return { checked: rows.length, invited, reminded, lapsed };
}

/** Recompute denormalised directory tiers where a status can have changed by the passage of time. */
export async function refreshTiers() {
  const t = Date.now();
  const rows = await all<{ user_id: string }>(
    `SELECT DISTINCT p.user_id FROM profiles p
     LEFT JOIN subscriptions s ON s.user_id = p.user_id
     LEFT JOIN verifications v ON v.user_id = p.user_id
     WHERE p.tier = 'active'
        OR (s.current_period_end BETWEEN ? AND ?)
        OR (v.valid_until BETWEEN ? AND ?)`,
    t - 30 * DAY_MS, t + DAY_MS, t - 3 * DAY_MS, t + DAY_MS,
  );
  let changed = 0;
  for (const r of rows) {
    const before = await first<{ tier: string }>("SELECT tier FROM profiles WHERE user_id = ?", r.user_id);
    const st = await refreshProfileTier(r.user_id);
    if (before?.tier !== st.tier) changed++;
  }
  return { checked: rows.length, changed };
}

/** Gentle reminder to enrolled learners who have paused for 3–21 days (opt-out respected; max weekly). */
export async function learningReminders(limit = 150) {
  const today = londonDay();
  const from = addDaysToDay(today, -21), to = addDaysToDay(today, -3);
  const rows = await all<{ id: string; email: string; name: string }>(
    `SELECT u.id, u.email, u.name FROM users u
     JOIN enrolments e ON e.user_id = u.id AND e.status = 'active'
     WHERE u.status = 'active' AND u.reminders_opt_in = 1
       AND NOT EXISTS (SELECT 1 FROM certificates c WHERE c.user_id = u.id AND c.status = 'valid')
       AND (SELECT MAX(day) FROM activity_days a WHERE a.user_id = u.id) BETWEEN ? AND ?
     LIMIT ?`,
    from, to, limit,
  );
  let sent = 0;
  for (const u of rows) {
    if (!(await once(u.id, "learning-reminder", weekStart(today)))) continue;
    const recs = await recommendations(u.id, true).catch(() => null);
    const next = recs?.next?.title ?? "your next lesson";
    const r = await sendEmail("learning-reminder", u.email, { name: u.name, next }, u.id);
    if (r.status !== "suppressed") sent++;
  }
  return { candidates: rows.length, sent };
}

const BACKUP_TABLES = [
  "users", "enrolments", "subscriptions", "payments", "discount_codes", "certificates", "verifications", "revalidations",
  "profiles", "enquiries", "settings", "content_overrides", "lesson_progress", "activity_results", "assessments",
  "sim_attempts", "xp_events", "user_achievements", "srs_items", "support_requests", "consent_records", "audit_log",
];

/** Logical backup of business tables to R2 as gzipped JSON. Keeps the newest 35. */
export async function backup() {
  const env = getEnv();
  if (!env.FILES) return { skipped: "no R2 binding" };
  const day = londonDay();
  const dump: Record<string, unknown[]> = {};
  const counts: Record<string, number> = {};
  for (const tbl of BACKUP_TABLES) {
    const rows = await all(`SELECT * FROM ${tbl}`);
    // assessments carry full papers; keep them but drop the bulky per-question payload of old attempts
    dump[tbl] = rows;
    counts[tbl] = rows.length;
  }
  const json = JSON.stringify({ version: 1, created_at: Date.now(), tables: dump });
  const gz = await new Response(new Blob([json]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer();
  const key = `backups/${day}.json.gz`;
  await env.FILES.put(key, gz, { httpMetadata: { contentType: "application/gzip" } });
  await run("INSERT OR REPLACE INTO backups (id, object_key, bytes, tables_json, created_at) VALUES (?, ?, ?, ?, ?)", day, key, gz.byteLength, JSON.stringify(counts), Date.now());
  const old = await all<{ id: string; object_key: string }>("SELECT id, object_key FROM backups ORDER BY created_at DESC LIMIT 100 OFFSET 35");
  for (const o of old) {
    await env.FILES.delete(o.object_key);
    await run("DELETE FROM backups WHERE id = ?", o.id);
  }
  return { key, bytes: gz.byteLength, pruned: old.length };
}

/** Spending and health guards: raise alerts and email administrators about critical ones. */
export async function healthChecks() {
  const s = await getSettings();
  const today = londonDay();
  const emails = await first<{ value: number }>("SELECT value FROM usage_counters WHERE day = ? AND metric = 'emails'", today);
  if ((emails?.value ?? 0) > s.limits.emailsPerDay * 0.8) await raiseAlert("email-volume", "warning", `Email volume at ${emails?.value} of the ${s.limits.emailsPerDay}/day cap`);
  const failed = await first<{ n: number }>("SELECT COUNT(*) AS n FROM email_outbox WHERE status = 'failed' AND created_at > ?", Date.now() - DAY_MS);
  if ((failed?.n ?? 0) >= 5) await raiseAlert("email-failures", "critical", `${failed?.n} emails failed in the last 24 hours`);
  const hooks = await first<{ n: number }>("SELECT COUNT(*) AS n FROM payment_events WHERE status = 'failed' AND received_at > ?", Date.now() - DAY_MS);
  if ((hooks?.n ?? 0) > 0) await raiseAlert("webhook-failures", "critical", `${hooks?.n} payment webhook events failed in the last 24 hours`);
  const requests = await first<{ n: number }>("SELECT COUNT(*) AS n FROM support_requests WHERE category = 'data-request' AND status = 'open' AND created_at < ?", Date.now() - 21 * DAY_MS);
  if ((requests?.n ?? 0) > 0) await raiseAlert("data-requests", "critical", `${requests?.n} data protection request(s) open for more than 21 days (statutory one-month limit)`);
  const views = await first<{ n: number }>("SELECT COUNT(*) AS n FROM analytics_events WHERE day = ?", addDaysToDay(today, -1));
  if ((views?.n ?? 0) > 500_000) await raiseAlert("traffic", "warning", `Unusual traffic: ${views?.n} analytics events yesterday — check for abuse before costs rise`);

  // Email administrators about new critical alerts (once each).
  const crit = await all<{ id: number; kind: string; message: string }>("SELECT id, kind, message FROM alerts WHERE severity = 'critical' AND acknowledged_at IS NULL AND created_at > ?", Date.now() - 2 * DAY_MS);
  let notified = 0;
  for (const a of crit) {
    if (!(await once("system", "alert", String(a.id)))) continue;
    for (const to of adminEmails()) { await sendEmail("admin-alert", to, { title: a.kind, message: a.message }); notified++; }
  }
  return { critical: crit.length, notified };
}

export async function runScheduled(jobs?: string[]): Promise<JobResult[]> {
  const all_: [string, () => Promise<unknown>][] = [
    ["cleanup", cleanup],
    ["reconcile", reconcileSubscriptions],
    ["tiers", refreshTiers],
    ["revalidation", revalidationJobs],
    ["reminders", () => learningReminders()],
    ["backup", backup],
    ["health", healthChecks],
  ];
  const results: JobResult[] = [];
  for (const [name, fn] of all_) {
    if (jobs && !jobs.includes(name)) continue;
    const t0 = Date.now();
    try {
      results.push({ job: name, ok: true, detail: await fn(), ms: Date.now() - t0 });
    } catch (e) {
      results.push({ job: name, ok: false, detail: String(e).slice(0, 300), ms: Date.now() - t0 });
      await raiseAlert("cron", "critical", `Scheduled job "${name}" failed: ${String(e).slice(0, 200)}`).catch(() => {});
    }
  }
  const ok = results.every((r) => r.ok);
  await run("INSERT OR REPLACE INTO usage_counters (day, metric, value) VALUES ('cron', 'last-run', ?)", Date.now());
  await run("INSERT OR REPLACE INTO usage_counters (day, metric, value) VALUES ('cron', 'last-ok', ?)", ok ? 1 : 0);
  await audit("system", "cron.run", null, results);
  return results;
}
