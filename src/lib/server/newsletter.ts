/**
 * ALA Briefing: campaigns and batched sending inside the daily email allowance. In production every
 * edition goes through Resend (Cloudflare Email Service is for transactional email only); without a
 * RESEND_API_KEY, campaigns are held rather than sent another way.
 *
 * Sending rules:
 *  - Only `active` (confirmed) subscribers whose topic preferences match the campaign's topics
 *    (a campaign without topics goes to every active subscriber; a subscriber without topic
 *    preferences receives every edition).
 *  - Each hourly run sends at most settings.insights.newsletterBatch emails, at most
 *    settings.insights.newsletterDailyCap newsletter emails per London day, and never uses the
 *    last TRANSACTIONAL_RESERVE share of settings.limits.emailsPerDay, which stays available for
 *    sign-in links, receipts and other transactional mail.
 *  - Every email carries the subscriber's one-click unsubscribe link and the RFC 8058
 *    List-Unsubscribe headers.
 */
import { all, first, run } from "./db";
import { newId } from "./crypto";
import { appUrl } from "./env";
import { audit, escapeHtml, raiseAlert } from "./security";
import { getSettings } from "./settings";
import { newsletterSendingReady, sendEmail } from "./email";
import { londonDay, DAY_MS } from "./time";
import { londonMidnight } from "./admin";
import { inlineMd as renderInline } from "./insights-render";
import { articleUrl, parse, saveArticle, LIVE_STATUSES, type InsightStatus } from "./insights";

export const TRANSACTIONAL_RESERVE = 0.2;
export const CAMPAIGN_STATUSES = ["draft", "scheduled", "sending", "sent", "cancelled"] as const;

export interface CampaignRow {
  id: string; subject: string; preheader: string | null; intro_md: string | null; article_ids_json: string | null; topics_json: string | null; audience?: string | null;
  status: (typeof CAMPAIGN_STATUSES)[number]; scheduled_at: number | null; started_at: number | null; sent_at: number | null;
  recipients: number; sent_count: number; web_article_id: string | null; created_by: string | null; created_at: number; updated_at: number;
}
export interface SubscriberRow {
  id: string; email: string; name: string | null; status: string; prefs_json: string | null; source: string | null; source_ref: string | null;
  consent_text: string | null; consent_at: number | null; unsubscribe_token: string; created_at: number; confirmed_at: number | null; unsubscribed_at: number | null;
}

export const getCampaign = (id: string) => first<CampaignRow>("SELECT * FROM newsletter_campaigns WHERE id = ?", id);

/** Topics a subscriber chose. Accepts `["careers", ...]` or `{ "topics": [...] }`. */
export function subscriberTopics(prefsJson: string | null): string[] {
  const p = parse<unknown>(prefsJson, null);
  const list = Array.isArray(p) ? p : p && typeof p === "object" && Array.isArray((p as { topics?: unknown }).topics) ? (p as { topics: unknown[] }).topics : [];
  return list.map((x) => String(x).toLowerCase().trim()).filter(Boolean);
}
export function matchesTopics(prefsJson: string | null, campaignTopics: string[]): boolean {
  if (!campaignTopics.length) return true;
  const mine = subscriberTopics(prefsJson);
  if (!mine.length) return true;
  const want = new Set(campaignTopics.map((t) => t.toLowerCase()));
  return mine.some((t) => want.has(t));
}

export const unsubscribeUrl = (token: string) => appUrl(`/insights/briefing/unsubscribe?token=${encodeURIComponent(token)}`);

interface DigestArticle { id: string; slug: string; title: string; dek: string | null; status: string }

async function campaignArticles(c: Pick<CampaignRow, "article_ids_json">): Promise<DigestArticle[]> {
  const ids = parse<string[]>(c.article_ids_json, []);
  if (!ids.length) return [];
  const rows = await all<DigestArticle>(`SELECT id, slug, title, dek, status FROM ins_articles WHERE id IN (${ids.map(() => "?").join(",")})`, ...ids);
  return ids.map((id) => rows.find((r) => r.id === id)).filter(Boolean) as DigestArticle[];
}

const FONT = "'Gill Sans Nova','Gill Sans','Gill Sans MT',Helvetica,Arial,sans-serif";
/** "[First name]" or "{first_name}" in an edition becomes the subscriber's first name, or "there". */
const FIRST_NAME_RE = /\[first name\]|\{first_?name\}/gi;
export const firstName = (name: string | null | undefined) => (name ?? "").trim().split(/\s+/)[0]?.slice(0, 40) || "there";

/**
 * Turn an edition's Markdown into email blocks. Supported: paragraphs (blank-line separated),
 * "# Heading" as the first block (replaces the subject as the email heading), "## Subheading",
 * bullet lists ("- " or "* "), and a block that is only a link "[Label](https://...)", which
 * becomes a button. Inline Markdown (bold, links) is escaped and sanitised by inlineMd.
 */
const inlineMd = (src: string) => renderInline(src).replace(/<a href=/g, '<a style="color:#14261F" href=');

export function editionBlocks(md: string, name: string | null): { heading: string | null; blocks: string[] } {
  const src = md.replace(FIRST_NAME_RE, () => firstName(name).replace(/[\\`*_[\]()#<>]/g, ""));
  let heading: string | null = null;
  const blocks: string[] = [];
  src.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean).forEach((b, i) => {
    const lines = b.split(/\n/).map((l) => l.trim()).filter(Boolean);
    if (i === 0 && /^#\s+/.test(b) && lines.length === 1) { heading = b.replace(/^#\s+/, "").slice(0, 150); return; }
    if (/^##\s+/.test(b) && lines.length === 1) {
      blocks.push(`<h2 style="margin:28px 0 12px;font:600 19px/1.3 ${FONT};color:#14261F">${inlineMd(b.replace(/^##\s+/, ""))}</h2>`);
      return;
    }
    if (lines.every((l) => /^[-*]\s+/.test(l))) {
      blocks.push(`<ul style="margin:0 0 16px;padding:0 0 0 22px;font:16px/1.6 ${FONT};word-spacing:.06em;color:#1C2321">${lines.map((l) => `<li style="margin:0 0 8px">${inlineMd(l.replace(/^[-*]\s+/, ""))}</li>`).join("")}</ul>`);
      return;
    }
    const btn = b.match(/^\[([^\]]{1,80})\]\((https?:\/\/[^\s)]{1,500})\)$/);
    if (btn) {
      blocks.push(`<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 24px"><tr><td style="background:#14261F;border-radius:2px"><a href="${escapeHtml(btn[2]!)}" style="display:inline-block;padding:14px 26px;font:600 15px/1 ${FONT};color:#fff;text-decoration:none;letter-spacing:.02em">${escapeHtml(btn[1]!)}</a></td></tr></table>`);
      return;
    }
    blocks.push(lines.map((l) => inlineMd(l)).join("<br>"));
  });
  return { heading, blocks };
}

/** Template data for the newsletter-campaign email (HTML is built here from escaped text). */
/** Add ?nl=<campaign id> to links to this site, so visits from the edition can be counted (anonymously). */
export function tagSiteLinks(html: string, campaignId: string): string {
  const origin = new URL(appUrl("/")).origin;
  return html.replace(/href="([^"]+)"/g, (m, href: string) => {
    let u: URL;
    try { u = new URL(href.replace(/&amp;/g, "&")); } catch { return m; }
    if (u.origin !== origin || u.searchParams.has("nl")) return m;
    u.searchParams.set("nl", campaignId);
    return `href="${escapeHtml(u.toString())}"`;
  });
}

export async function campaignEmailData(c: CampaignRow, token: string | null, name: string | null = null) {
  const arts = (await campaignArticles(c)).filter((a) => LIVE_STATUSES.includes(a.status as InsightStatus));
  const { heading, blocks } = editionBlocks(c.intro_md ?? "", name);
  const items = arts.map((a) => `<strong><a href="${appUrl(articleUrl(a.slug))}" style="color:#14261F">${escapeHtml(a.title)}</a></strong>${a.dek ? `<br>${escapeHtml(a.dek)}` : ""}`);
  return {
    subject: c.subject,
    heading: heading ?? c.subject,
    preheader: c.preheader ?? "",
    body_html: tagSiteLinks([...blocks, ...(items.length ? ["<strong>In this edition</strong>", ...items] : [])].join("\n\n"), c.id),
    unsubscribe: token ? unsubscribeUrl(token) : appUrl("/insights/briefing/unsubscribe"),
  };
}

/** Recipients still to receive a campaign (active, matching topics, not yet sent). */
/** A failed send is retried an hour later, up to this many attempts in all. */
const SEND_ATTEMPTS = 3;

export type Audience = "all" | "not_registered";
export const AUDIENCES: Record<Audience, string> = {
  all: "All subscribers",
  not_registered: "Subscribers who have not registered (no Academy account, so not enrolled)",
};
export const parseAudience = (v: unknown): Audience => (v === "not_registered" ? "not_registered" : "all");
/** SQL condition on newsletter_subscribers s for an audience. */
const audienceSql = (a: Audience) => a === "not_registered" ? " AND NOT EXISTS (SELECT 1 FROM users u WHERE lower(u.email) = lower(s.email))" : "";

async function pendingRecipients(c: CampaignRow, limit: number): Promise<SubscriberRow[]> {
  const topics = parse<string[]>(c.topics_json, []);
  const rows = await all<SubscriberRow>(
    `SELECT s.* FROM newsletter_subscribers s WHERE s.status = 'active'${audienceSql(parseAudience(c.audience))}
       AND NOT EXISTS (SELECT 1 FROM newsletter_sends x WHERE x.campaign_id = ? AND x.subscriber_id = s.id
         AND (x.status = 'sent' OR x.attempts >= ? OR x.sent_at > ?))
     ORDER BY s.confirmed_at, s.created_at`, c.id, SEND_ATTEMPTS, Date.now() - 3_600_000);
  return rows.filter((r) => matchesTopics(r.prefs_json, topics)).slice(0, limit);
}

export async function countRecipients(topics: string[], audience: Audience = "all") {
  const rows = await all<{ prefs_json: string | null }>(`SELECT s.prefs_json FROM newsletter_subscribers s WHERE s.status = 'active'${audienceSql(audience)}`);
  return rows.filter((r) => matchesTopics(r.prefs_json, topics)).length;
}

/** How many newsletter emails may go out right now under every cap. */
export async function sendingBudget(now = Date.now()) {
  const s = await getSettings();
  const since = londonMidnight(londonDay(now));
  const newsletterToday = (await first<{ n: number }>("SELECT COUNT(*) AS n FROM newsletter_sends WHERE status = 'sent' AND sent_at >= ?", since))?.n ?? 0;
  const emailsToday = (await first<{ value: number }>("SELECT value FROM usage_counters WHERE day = ? AND metric = 'emails'", londonDay(now)))?.value ?? 0;
  const globalRoom = Math.floor(s.limits.emailsPerDay * (1 - TRANSACTIONAL_RESERVE)) - emailsToday;
  const budget = Math.max(0, Math.min(s.insights.newsletterBatch, s.insights.newsletterDailyCap - newsletterToday, globalRoom));
  return { budget, newsletterToday, emailsToday, batch: s.insights.newsletterBatch, dailyCap: s.insights.newsletterDailyCap, emailsPerDay: s.limits.emailsPerDay };
}

/** Hourly cron: start due campaigns and send the next batch. Signature used by cron.ts. */
export async function newsletterJobs(now = Date.now()) {
  const s = await getSettings();
  if (!s.insights.enabled) return { sent: 0 };
  // Editions go only through Resend. Without its key, hold every campaign (nothing is marked sent or failed).
  if (!newsletterSendingReady()) {
    const waiting = (await first<{ n: number }>("SELECT COUNT(*) AS n FROM newsletter_campaigns WHERE status = 'sending' OR (status = 'scheduled' AND scheduled_at <= ?)", now))?.n ?? 0;
    if (waiting) await raiseAlert("newsletter-provider", "warning", "ALA Briefing editions are waiting: add the RESEND_API_KEY secret so they can be sent through Resend.");
    return { sent: 0, held: waiting };
  }
  const due = await all<CampaignRow>("SELECT * FROM newsletter_campaigns WHERE status = 'scheduled' AND scheduled_at <= ?", now);
  for (const c of due) {
    const recipients = await countRecipients(parse<string[]>(c.topics_json, []), parseAudience(c.audience));
    await run("UPDATE newsletter_campaigns SET status = 'sending', started_at = ?, recipients = ?, updated_at = ? WHERE id = ? AND status = 'scheduled'", now, recipients, now, c.id);
    await audit(null, "newsletter.sending_started", c.id, { recipients });
  }
  let sent = 0;
  let { budget } = await sendingBudget(now);
  const sending = await all<CampaignRow>("SELECT * FROM newsletter_campaigns WHERE status = 'sending' ORDER BY started_at");
  for (const c of sending) {
    if (budget <= 0) break;
    const batch = await pendingRecipients(c, budget);
    let capped = false;
    for (const sub of batch) {
      const data = await campaignEmailData(c, sub.unsubscribe_token, sub.name);
      const r = await sendEmail("newsletter-campaign", sub.email, data, null, { unsubscribeUrl: data.unsubscribe });
      if (r.status === "suppressed") { capped = true; break; } // global cap reached: retry next run, record nothing
      const ok = r.status === "sent" || r.status === "logged";
      await run(
        `INSERT INTO newsletter_sends (campaign_id, subscriber_id, status, sent_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(campaign_id, subscriber_id) DO UPDATE SET status = excluded.status, sent_at = excluded.sent_at, attempts = newsletter_sends.attempts + 1
         WHERE newsletter_sends.status != 'sent'`,
        c.id, sub.id, ok ? "sent" : "failed", Date.now(),
      );
      if (ok) { sent++; budget--; }
    }
    const done = (await first<{ n: number }>("SELECT COUNT(*) AS n FROM newsletter_sends WHERE campaign_id = ? AND status = 'sent'", c.id))?.n ?? 0;
    await run("UPDATE newsletter_campaigns SET sent_count = ?, updated_at = ? WHERE id = ?", done, Date.now(), c.id);
    if (capped) break;
    const retrying = (await first<{ n: number }>("SELECT COUNT(*) AS n FROM newsletter_sends x JOIN newsletter_subscribers s ON s.id = x.subscriber_id AND s.status = 'active' WHERE x.campaign_id = ? AND x.status != 'sent' AND x.attempts < ?", c.id, SEND_ATTEMPTS))?.n ?? 0;
    if (!retrying && !(await pendingRecipients(c, 1)).length) {
      await run("UPDATE newsletter_campaigns SET status = 'sent', sent_at = ?, updated_at = ? WHERE id = ?", Date.now(), Date.now(), c.id);
      await audit(null, "newsletter.sent", c.id, { sent: done });
    }
  }
  return { sent };
}

export async function createCampaign(input: { subject: string; preheader?: string; intro_md?: string; article_ids?: string[]; topics?: string[] }, actorId: string) {
  const id = newId("nlc_");
  const t = Date.now();
  await run("INSERT INTO newsletter_campaigns (id, subject, preheader, intro_md, article_ids_json, topics_json, status, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?)",
    id, input.subject, input.preheader ?? null, input.intro_md ?? null, JSON.stringify(input.article_ids ?? []), JSON.stringify(input.topics ?? []), actorId, t, t);
  await audit(actorId, "newsletter.campaign_created", id, { subject: input.subject });
  return id;
}

/** Draft a digest of everything published since the last sent campaign (or the last 30 days). */
export async function generateDigest(actorId: string) {
  const last = await first<{ sent_at: number }>("SELECT sent_at FROM newsletter_campaigns WHERE status = 'sent' AND sent_at IS NOT NULL ORDER BY sent_at DESC LIMIT 1");
  const since = last?.sent_at ?? Date.now() - 30 * DAY_MS;
  const arts = await all<{ id: string; title: string }>(
    "SELECT id, title FROM ins_articles WHERE status IN ('published','update-required') AND format != 'briefing' AND published_at >= ? ORDER BY published_at DESC LIMIT 12", since);
  const date = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", day: "numeric", month: "long", year: "numeric" }).format(new Date());
  const id = await createCampaign({
    subject: `ALA Briefing, ${date}`,
    preheader: arts.length ? `${arts.length} new article${arts.length === 1 ? "" : "s"} from ALA Insights.` : "News from ALA Insights.",
    intro_md: "",
    article_ids: arts.map((a) => a.id),
    topics: [],
  }, actorId);
  return { id, count: arts.length, since };
}

/** Create a draft web edition (format "briefing") from a campaign. Never published automatically. */
export async function campaignToWebDraft(c: CampaignRow, actorId: string) {
  if (c.web_article_id) return c.web_article_id;
  const arts = await campaignArticles(c);
  const body = [
    c.intro_md?.trim() || "",
    arts.length ? "## In this edition" : "",
    ...arts.map((a) => `- [${a.title.replace(/[[\]]/g, "")}](${articleUrl(a.slug)})${a.dek ? `: ${a.dek}` : ""}`),
  ].filter(Boolean).join("\n\n");
  const saved = await saveArticle(null, { title: c.subject.length >= 5 ? c.subject : `ALA Briefing ${c.subject}`, dek: c.preheader ?? null, body_md: body, format: "briefing", status: "draft", revision_note: `Web edition of campaign ${c.id}` }, actorId);
  await run("UPDATE newsletter_campaigns SET web_article_id = ?, updated_at = ? WHERE id = ?", saved.id, Date.now(), c.id);
  return saved.id;
}
