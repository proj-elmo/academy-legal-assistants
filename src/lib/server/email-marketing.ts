/**
 * Email marketing (ALA Briefing) analytics for the admin dashboard. Everything is computed from
 * the Academy's own records: subscribers, sends, unsubscribe reasons, Resend bounce and complaint
 * webhooks, and anonymous visit counts from edition links. Opens are not tracked.
 */
import { all, first } from "./db";
import { getEnv, sendsRealEmail } from "./env";
import { newsletterFrom } from "./email";
import { getSettings } from "./settings";
import { londonDay, DAY_MS } from "./time";
import { londonMidnight } from "./admin";
import { sendingBudget } from "./newsletter";

/** Resend free plan (checked 28 December 2026): 100 emails a day, 3,000 a month. */
export const RESEND_FREE = { perDay: 100, perMonth: 3000 };
/** Gmail's bulk-sender guidance: keep the reported spam rate below 0.1%, and never reach 0.3%. */
export const COMPLAINT_RATE = { aim: 0.001, limit: 0.003 };
/** Days after an edition within which an unsubscribe, bounce or complaint is attributed to it. */
export const ATTRIBUTION_DAYS = 7;

const n = async (sql: string, ...p: unknown[]) => (await first<{ n: number }>(sql, ...p))?.n ?? 0;

export async function sendingSetup() {
  const env = getEnv();
  const s = await getSettings();
  return {
    live: sendsRealEmail(),
    resendKey: Boolean(env.RESEND_API_KEY),
    webhookSecret: Boolean(env.RESEND_WEBHOOK_SECRET),
    from: newsletterFrom(env),
    batch: s.insights.newsletterBatch,
    dailyCap: s.insights.newsletterDailyCap,
  };
}

export async function overview(now = Date.now()) {
  const since30 = now - 30 * DAY_MS;
  const monthStart = Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), 1);
  const counts = await all<{ status: string; n: number }>("SELECT status, COUNT(*) AS n FROM newsletter_subscribers GROUP BY status");
  const c = (st: string) => counts.find((x) => x.status === st)?.n ?? 0;
  const joined30 = await n("SELECT COUNT(*) AS n FROM newsletter_subscribers WHERE COALESCE(confirmed_at, created_at) >= ? AND status != 'pending'", since30);
  const left30 = await all<{ reason: string; n: number }>("SELECT COALESCE(unsubscribe_reason, 'link') AS reason, COUNT(*) AS n FROM newsletter_subscribers WHERE unsubscribed_at >= ? GROUP BY 1", since30);
  const reason = (r: string) => left30.find((x) => x.reason === r)?.n ?? 0;
  const sent30 = await n("SELECT COUNT(*) AS n FROM newsletter_sends WHERE status = 'sent' AND sent_at >= ?", since30);
  const sentMonth = await n("SELECT COUNT(*) AS n FROM newsletter_sends WHERE status = 'sent' AND sent_at >= ?", monthStart);
  const visits30 = await n("SELECT COALESCE(SUM(n), 0) AS n FROM newsletter_clicks WHERE day >= ?", londonDay(since30));
  const budget = await sendingBudget(now);
  const bounces = reason("bounce"), complaints = reason("complaint");
  return {
    active: c("active"), pending: c("pending"), unsubscribed: c("unsubscribed"), bounced: c("bounced"),
    joined30, unsubscribed30: reason("link") + reason("admin"), bounces30: bounces, complaints30: complaints,
    net30: joined30 - (reason("link") + reason("admin") + bounces + complaints),
    sent30, sentMonth, sentToday: budget.newsletterToday, canSendNow: budget.budget, visits30,
    bounceRate: sent30 ? bounces / sent30 : 0,
    complaintRate: sent30 ? complaints / sent30 : 0,
  };
}

/** Weekly joins and departures for the last `weeks` weeks (Monday-start, London time). */
export async function growth(weeks = 12, now = Date.now()) {
  const today = new Date(`${londonDay(now)}T12:00:00Z`);
  const dow = (today.getUTCDay() + 6) % 7;
  const start = londonMidnight(londonDay(today.getTime() - dow * DAY_MS - (weeks - 1) * 7 * DAY_MS));
  const joins = await all<{ t: number }>("SELECT COALESCE(confirmed_at, created_at) AS t FROM newsletter_subscribers WHERE status != 'pending' AND COALESCE(confirmed_at, created_at) >= ?", start);
  const leaves = await all<{ t: number; reason: string }>("SELECT unsubscribed_at AS t, COALESCE(unsubscribe_reason, 'link') AS reason FROM newsletter_subscribers WHERE unsubscribed_at >= ?", start);
  const rows = Array.from({ length: weeks }, (_, i) => ({ week: londonDay(start + i * 7 * DAY_MS + 12 * 3600_000), joined: 0, unsubscribed: 0, bounced: 0, complained: 0 }));
  const idx = (t: number) => Math.min(weeks - 1, Math.max(0, Math.floor((t - start) / (7 * DAY_MS))));
  for (const j of joins) rows[idx(j.t)]!.joined++;
  for (const l of leaves) {
    const r = rows[idx(l.t)]!;
    if (l.reason === "bounce") r.bounced++; else if (l.reason === "complaint") r.complained++; else r.unsubscribed++;
  }
  return rows;
}

export interface CampaignPerf {
  id: string; subject: string; status: string; started_at: number | null; sent_at: number | null; recipients: number;
  sent: number; failed: number; visits: number; unsubscribed: number; bounced: number; complained: number;
}

/** Per-edition results. Departures count when they happen within ATTRIBUTION_DAYS of that person's email. */
export async function campaignPerformance(limit = 50, onlyId?: string): Promise<CampaignPerf[]> {
  const win = ATTRIBUTION_DAYS * DAY_MS;
  return all<CampaignPerf>(
    `SELECT c.id, c.subject, c.status, c.started_at, c.sent_at, c.recipients,
       (SELECT COUNT(*) FROM newsletter_sends x WHERE x.campaign_id = c.id AND x.status = 'sent') AS sent,
       (SELECT COUNT(*) FROM newsletter_sends x WHERE x.campaign_id = c.id AND x.status = 'failed') AS failed,
       (SELECT COALESCE(SUM(k.n), 0) FROM newsletter_clicks k WHERE k.campaign_id = c.id) AS visits,
       (SELECT COUNT(*) FROM newsletter_sends x JOIN newsletter_subscribers s ON s.id = x.subscriber_id
          WHERE x.campaign_id = c.id AND x.status = 'sent' AND s.unsubscribed_at BETWEEN x.sent_at AND x.sent_at + ? AND COALESCE(s.unsubscribe_reason, 'link') IN ('link', 'admin')) AS unsubscribed,
       (SELECT COUNT(*) FROM newsletter_sends x JOIN newsletter_subscribers s ON s.id = x.subscriber_id
          WHERE x.campaign_id = c.id AND x.status = 'sent' AND s.unsubscribed_at BETWEEN x.sent_at AND x.sent_at + ? AND s.unsubscribe_reason = 'bounce') AS bounced,
       (SELECT COUNT(*) FROM newsletter_sends x JOIN newsletter_subscribers s ON s.id = x.subscriber_id
          WHERE x.campaign_id = c.id AND x.status = 'sent' AND s.unsubscribed_at BETWEEN x.sent_at AND x.sent_at + ? AND s.unsubscribe_reason = 'complaint') AS complained
     FROM newsletter_campaigns c
     WHERE c.status IN ('sending', 'sent', 'cancelled') ${onlyId ? "AND c.id = ?" : ""}
     ORDER BY COALESCE(c.started_at, c.updated_at) DESC LIMIT ?`,
    win, win, win, ...(onlyId ? [onlyId] : []), limit,
  );
}

export async function sources() {
  return all<{ source: string; n: number; active: number }>(
    "SELECT COALESCE(source, 'unknown') AS source, COUNT(*) AS n, SUM(status = 'active') AS active FROM newsletter_subscribers GROUP BY 1 ORDER BY n DESC LIMIT 20");
}

export const pct = (x: number, digits = 1) => `${(x * 100).toFixed(digits)}%`;
