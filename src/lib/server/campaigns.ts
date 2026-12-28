/**
 * Campaign landing pages (/welcome/<slug>) and their funnel.
 *
 * - Campaigns are data (campaigns.config_json), edited by administrators from templates; no deploy is needed.
 * - The campaign a visitor came from travels in links as ?cx=<slug>~<variant> (no personal data). With
 *   analytics consent it is also remembered in a first-party cookie; without consent it reaches the
 *   free lesson, registration and checkout through the URL only.
 * - An account is linked to at most one campaign (campaign_members, first wins). Paid enrolments and
 *   revenue are reported through that link from Stripe-confirmed payments, so the report never relies
 *   on browser events for money.
 * - A campaign may name a partner: its referral code is added to every call to action so the existing
 *   referral attribution and commission ledger apply unchanged (referrals.ts).
 */
import type { AstroCookies } from "astro";
import { all, first, parseJson, run } from "./db";
import { newId, randomToken } from "./crypto";
import { audit } from "./security";
import { isProduction } from "./env";
import { londonDay } from "./time";
import { EXERCISES } from "./free-lesson";
import {
  TEMPLATES, applyVariant, chooseVariant, decodeContext, encodeContext, experimentVerdict, normaliseConfig, normaliseExperiment,
  DEFAULT_EXPERIMENT, type ArmStats, type CampaignConfig, type Experiment,
} from "../engine/campaign";

export type CampaignStatus = "draft" | "preview" | "published" | "archived";
export const CX_COOKIE = "ala_cx";

export interface CampaignRow {
  id: string; slug: string; name: string; status: CampaignStatus; partner_id: string | null; template: string | null;
  config_json: string; experiment_json: string | null; preview_token: string | null; published_at: number | null;
  created_by: string | null; created_at: number; updated_at: number;
}

const BASE = TEMPLATES.blank!.config;

export function configOf(row: Pick<CampaignRow, "config_json" | "template">): CampaignConfig {
  const base = (row.template && TEMPLATES[row.template]?.config) || BASE;
  const r = normaliseConfig(parseJson(row.config_json, {}), base);
  return r.ok ? r.config : base;
}
export function experimentOf(row: Pick<CampaignRow, "experiment_json">): Experiment {
  const r = normaliseExperiment(parseJson(row.experiment_json, DEFAULT_EXPERIMENT));
  return r.ok ? r.experiment : { ...DEFAULT_EXPERIMENT, ...parseJson<Partial<Experiment>>(row.experiment_json, {}), status: "off" };
}

export const campaignById = (id: string) => first<CampaignRow>("SELECT * FROM campaigns WHERE id = ?", id);
export const campaignBySlug = (slug: string) => first<CampaignRow>("SELECT * FROM campaigns WHERE slug = ?", slug);
export const listCampaigns = () => all<CampaignRow>("SELECT * FROM campaigns ORDER BY status = 'archived', updated_at DESC");

export interface PartnerInfo { id: string; code: string; status: string; name: string; branding_approved_at: number | null }

/** A campaign for public display: published, or a draft/preview with the right preview token. */
export async function loadPublicCampaign(slug: string, previewToken?: string | null) {
  const row = await campaignBySlug(slug);
  if (!row || row.status === "archived") return null;
  const preview = row.status !== "published";
  if (preview && (!previewToken || previewToken !== row.preview_token)) return null;
  const partner = row.partner_id ? await first<PartnerInfo>("SELECT id, code, status, name, branding_approved_at FROM partners WHERE id = ?", row.partner_id) : null;
  let config = configOf(row);
  // A partner logo appears only once the partner's branding has been approved (as on partner pages).
  if (partner && !partner.branding_approved_at) config = { ...config, partner: { ...config.partner, logo: null } };
  return { row, config, experiment: experimentOf(row), partner: partner && partner.status === "active" ? partner : null, preview };
}

/**
 * The variant this visitor sees. ?v= forces a variant on preview links (for checking copy). With consent
 * the variant is remembered in the campaign cookie; without it, the bucket comes from the visitor id,
 * which rotates daily, so a returning visitor without consent may see another variant on another day.
 */
export function visitorVariant(o: { row: CampaignRow; experiment: Experiment; visitor: string; cookies: AstroCookies; forced?: string | null; preview: boolean }) {
  if (o.preview && o.forced && o.experiment.variants.some((v) => v.id === o.forced)) return o.forced;
  const remembered = rememberedContext(o.cookies);
  const prior = remembered && remembered.slug === o.row.slug ? remembered.variant : null;
  return chooseVariant(o.experiment, `${o.row.id}:${o.visitor}`, prior);
}

export function rememberContext(cookies: AstroCookies, consent: string | null, slug: string, variant: string) {
  if (consent !== "analytics") return;
  cookies.set(CX_COOKIE, encodeContext(slug, variant), { path: "/", httpOnly: true, sameSite: "lax", secure: isProduction(), maxAge: 90 * 86_400 });
}
export function rememberedContext(cookies: AstroCookies) {
  return decodeContext(cookies.get(CX_COOKIE)?.value);
}

export interface CampaignContext { campaignId: string; slug: string; variant: string }

/** Resolve ?cx= (or the consented cookie) to a live campaign. Drafts count only on preview links, which are not tracked. */
export async function resolveContext(raw: unknown, cookies?: AstroCookies | null): Promise<CampaignContext | null> {
  const ctx = decodeContext(raw) ?? (cookies ? rememberedContext(cookies) : null);
  if (!ctx) return null;
  const row = await first<{ id: string; status: string }>("SELECT id, status FROM campaigns WHERE slug = ?", ctx.slug);
  if (!row || row.status !== "published") return null;
  return { campaignId: row.id, slug: ctx.slug, variant: ctx.variant };
}

export { applyVariant };

// ------------------------------------------------------------------ tracking

/** One visit per visitor per day (preview links and bots are not counted by the caller). */
export async function recordVisit(campaignId: string, variant: string, visitor: string, userId: string | null) {
  if (!visitor) return;
  const t = Date.now();
  try {
    await run("INSERT OR IGNORE INTO campaign_visits (campaign_id, variant, visitor, day, user_id, created_at) VALUES (?, ?, ?, ?, ?, ?)", campaignId, variant, visitor, londonDay(t), userId, t);
  } catch { /* tracking never breaks the page */ }
}

export const CAMPAIGN_EVENTS = ["cta_primary", "cta_secondary", "cta_pricing", "pricing_seen", "directory_used", "demo_used", "profile_preview", "inbox_used"] as const;
export type CampaignEvent = (typeof CAMPAIGN_EVENTS)[number];

export async function recordEvent(campaignId: string, variant: string, visitor: string, event: CampaignEvent) {
  if (!visitor) return;
  const t = Date.now();
  try {
    await run("INSERT OR IGNORE INTO campaign_events (campaign_id, variant, visitor, event, day, created_at) VALUES (?, ?, ?, ?, ?, ?)", campaignId, variant, visitor, event, londonDay(t), t);
  } catch { /* ignore */ }
}

/** Link an account to the campaign it came from. The first campaign wins; later ones are ignored. */
export async function joinCampaign(userId: string, ctx: CampaignContext | null, source: "register" | "lesson" | "checkout" | "signed-in", newAccount = false) {
  if (!ctx || !userId) return false;
  try {
    const r = await run(
      "INSERT OR IGNORE INTO campaign_members (user_id, campaign_id, variant, source, new_account, joined_at) VALUES (?, ?, ?, ?, ?, ?)",
      userId, ctx.campaignId, ctx.variant, source, newAccount ? 1 : 0, Date.now(),
    );
    return (r.meta.changes ?? 0) > 0;
  } catch { return false; }
}

/** Join from a claimed free-lesson attempt that began on a campaign page. */
export async function joinFromAttempt(userId: string, attempt: { campaign_id?: string | null; campaign_variant?: string | null } | null) {
  if (!attempt?.campaign_id) return false;
  const row = await first<{ slug: string }>("SELECT slug FROM campaigns WHERE id = ?", attempt.campaign_id);
  if (!row) return false;
  return joinCampaign(userId, { campaignId: attempt.campaign_id, slug: row.slug, variant: attempt.campaign_variant || "a" }, "lesson");
}

export async function membershipOf(userId: string) {
  return first<{ campaign_id: string; variant: string; slug: string; name: string; config_json: string; template: string | null }>(
    "SELECT m.campaign_id, m.variant, c.slug, c.name, c.config_json, c.template FROM campaign_members m JOIN campaigns c ON c.id = m.campaign_id WHERE m.user_id = ?", userId,
  );
}

// ------------------------------------------------------------------ admin

export async function createFromTemplate(templateId: string, slug: string, name: string, actorId: string) {
  const t = TEMPLATES[templateId];
  if (!t) throw new Error("Unknown template");
  const id = newId("cmp_");
  const now = Date.now();
  await run(
    "INSERT INTO campaigns (id, slug, name, status, partner_id, template, config_json, experiment_json, preview_token, published_at, created_by, created_at, updated_at) VALUES (?, ?, ?, 'draft', NULL, ?, ?, ?, ?, NULL, ?, ?, ?)",
    id, slug, name, templateId, JSON.stringify(t.config), JSON.stringify(t.experiment), randomToken(12), actorId, now, now,
  );
  await audit(actorId, "campaign.create", id, { template: templateId, slug });
  return id;
}

export async function saveCampaign(id: string, o: { slug: string; name: string; status: CampaignStatus; partnerId: string | null; config: CampaignConfig; experiment: Experiment }, actorId: string) {
  const prev = await campaignById(id);
  if (!prev) throw new Error("Campaign not found");
  const prevExp = experimentOf(prev);
  const t = Date.now();
  const exp = { ...o.experiment };
  // The clock for an experiment starts when it first runs, and stops when it ends.
  if (exp.status === "running" && prevExp.status !== "running" && !exp.startedAt) exp.startedAt = t;
  if (exp.status === "ended" && prevExp.status !== "ended") exp.endedAt = t;
  await run(
    `UPDATE campaigns SET slug = ?, name = ?, status = ?, partner_id = ?, config_json = ?, experiment_json = ?,
       preview_token = COALESCE(preview_token, ?), published_at = CASE WHEN ? = 'published' THEN COALESCE(published_at, ?) ELSE published_at END, updated_at = ? WHERE id = ?`,
    o.slug, o.name, o.status, o.partnerId, JSON.stringify(o.config), JSON.stringify(exp), randomToken(12), o.status, t, t, id,
  );
  await audit(actorId, "campaign.update", id, { status: o.status, from: prev.status, experiment: exp.status });
}

// ------------------------------------------------------------------ report

export interface CampaignReport {
  steps: { key: string; label: string; n: number; hint: string }[];
  arms: (ArmStats & { ctaClicks: number; lessonCompletes: number; checkoutStarts: number; revenuePerVisitorPence: number })[];
  revenue: { enrolmentPence: number; membershipPence: number; refundsPence: number };
  lessonProgress: number[];
  revenuePerVisitorPence: number;
  verdict: ReturnType<typeof experimentVerdict> | null;
}

/** Stripe-confirmed (or mock, in development) payments; development and sample rows excluded. */
const PAID = "p.status IN ('paid','refunded','partially_refunded','disputed') AND p.provider IN ('stripe','mock') AND p.provider_ref NOT LIKE 'dev%' AND p.provider_ref NOT LIKE 'sample%'";

/**
 * The campaign funnel for a period. Visits, clicks and lesson starts are counted in the period. People
 * are counted as a cohort: accounts that joined in the period, with their checkouts, Stripe-confirmed
 * purchases and revenue (net of refunds) at any time after they joined.
 */
export async function campaignReport(row: CampaignRow, fromTs: number, toTs: number): Promise<CampaignReport> {
  const id = row.id;
  const exp = experimentOf(row);
  const fromDay = londonDay(fromTs), toDay = londonDay(toTs - 1);
  const [visits, events, attempts, members, checkouts, purchases, revenue] = await Promise.all([
    all<{ variant: string; n: number }>("SELECT variant, COUNT(DISTINCT visitor || day) AS n FROM campaign_visits WHERE campaign_id = ? AND day >= ? AND day <= ? GROUP BY variant", id, fromDay, toDay),
    all<{ variant: string; event: string; n: number }>("SELECT variant, event, COUNT(DISTINCT visitor || day) AS n FROM campaign_events WHERE campaign_id = ? AND day >= ? AND day <= ? GROUP BY variant, event", id, fromDay, toDay),
    all<{ variant: string | null; state_json: string; completed_at: number | null }>("SELECT campaign_variant AS variant, state_json, completed_at FROM free_lesson_attempts WHERE campaign_id = ? AND started_at >= ? AND started_at < ?", id, fromTs, toTs),
    all<{ variant: string; n: number; created: number }>("SELECT variant, COUNT(*) AS n, COALESCE(SUM(new_account),0) AS created FROM campaign_members WHERE campaign_id = ? AND joined_at >= ? AND joined_at < ? GROUP BY variant", id, fromTs, toTs),
    all<{ variant: string; n: number }>(
      `SELECT m.variant, COUNT(DISTINCT c.user_id) AS n FROM campaign_members m JOIN checkout_attempts c ON c.user_id = m.user_id AND c.created_at >= m.joined_at
       WHERE m.campaign_id = ? AND m.joined_at >= ? AND m.joined_at < ? AND c.product IN ('certification','complete') GROUP BY m.variant`, id, fromTs, toTs),
    all<{ variant: string; n: number }>(
      `SELECT m.variant, COUNT(DISTINCT p.user_id) AS n FROM campaign_members m JOIN payments p ON p.user_id = m.user_id AND p.created_at >= m.joined_at
       WHERE m.campaign_id = ? AND m.joined_at >= ? AND m.joined_at < ? AND p.kind = 'enrolment' AND ${PAID} GROUP BY m.variant`, id, fromTs, toTs),
    all<{ variant: string; kind: string; gross: number; refunds: number }>(
      `SELECT m.variant, p.kind, COALESCE(SUM(p.amount_pence),0) AS gross, COALESCE(SUM(p.refunded_pence),0) AS refunds FROM campaign_members m JOIN payments p ON p.user_id = m.user_id AND p.created_at >= m.joined_at
       WHERE m.campaign_id = ? AND m.joined_at >= ? AND m.joined_at < ? AND ${PAID} GROUP BY m.variant, p.kind`, id, fromTs, toTs),
  ]);

  const variantIds = new Set<string>([...exp.variants.map((v) => v.id), ...visits.map((v) => v.variant), ...members.map((m) => m.variant)]);
  if (!variantIds.size) variantIds.add("a");
  const label = (v: string) => exp.variants.find((x) => x.id === v)?.label ?? `Variant ${v.toUpperCase()}`;
  const pick = <T extends { variant: string | null }>(rows: T[], v: string) => rows.filter((r) => (r.variant ?? "a") === v);
  const sum = (rows: { n: number }[]) => rows.reduce((a, r) => a + r.n, 0);
  const progress = new Array(EXERCISES.length + 1).fill(0);
  for (const a of attempts) {
    const st = parseJson<{ ex?: Record<string, { done?: boolean }> }>(a.state_json, {});
    progress[EXERCISES.filter((e) => st.ex?.[e]?.done).length]++;
  }
  const net = (v: string | null, kinds: string[]) => revenue.filter((r) => (v === null || r.variant === v) && kinds.includes(r.kind)).reduce((a, r) => a + r.gross - r.refunds, 0);
  const arms = [...variantIds].sort().map((v) => {
    const visitors = sum(pick(visits, v));
    const rev = net(v, ["enrolment", "instalment", "subscription"]);
    return {
      id: v, label: label(v), visitors,
      ctaClicks: sum(pick(events, v).filter((e) => e.event === "cta_primary")),
      lessonStarts: pick(attempts, v).length,
      lessonCompletes: pick(attempts, v).filter((a) => a.completed_at).length,
      registrations: sum(pick(members, v)),
      checkoutStarts: sum(pick(checkouts, v)),
      purchases: sum(pick(purchases, v)),
      revenuePence: rev,
      revenuePerVisitorPence: visitors ? rev / visitors : 0,
    };
  });
  const tot = (k: keyof (typeof arms)[number]) => arms.reduce((a, r) => a + (r[k] as number), 0);
  const ev = (name: string) => sum(events.filter((e) => e.event === name));
  const visitorsTotal = tot("visitors");
  const totalRevenue = net(null, ["enrolment", "instalment", "subscription"]);
  const live = exp.variants.length >= 2 && exp.status !== "off";
  return {
    steps: [
      { key: "visits", label: "Landing page visitors", n: visitorsTotal, hint: "Distinct visitors per day (preview links and bots excluded)" },
      { key: "cta", label: "Clicked the free lesson", n: tot("ctaClicks"), hint: "Primary call to action, once per visitor per day" },
      { key: "lesson_start", label: "Started the free lesson", n: tot("lessonStarts"), hint: "Free lessons begun from this campaign" },
      { key: "lesson_complete", label: "Completed the free lesson", n: tot("lessonCompletes"), hint: "Of the lessons begun in the period" },
      { key: "register", label: "Accounts linked", n: tot("registrations"), hint: `New or signed-in accounts linked to the campaign (${members.reduce((a, m) => a + m.created, 0)} new)` },
      { key: "pricing", label: "Saw pricing", n: ev("pricing_seen"), hint: "Pricing section scrolled into view on the landing page" },
      { key: "checkout", label: "Started checkout", n: tot("checkoutStarts"), hint: "Linked accounts that started an enrolment checkout" },
      { key: "purchase", label: "Paid enrolments", n: tot("purchases"), hint: "Stripe-confirmed first payments by linked accounts" },
    ],
    arms,
    revenue: { enrolmentPence: net(null, ["enrolment", "instalment"]), membershipPence: net(null, ["subscription"]), refundsPence: revenue.reduce((a, r) => a + r.refunds, 0) },
    lessonProgress: progress,
    revenuePerVisitorPence: visitorsTotal ? totalRevenue / visitorsTotal : 0,
    verdict: live ? experimentVerdict(exp, arms) : null,
  };
}

/** Variant label for display. */
export const variantLabel = (exp: Experiment, id: string) => exp.variants.find((v) => v.id === id)?.label ?? `Variant ${id.toUpperCase()}`;

// ------------------------------------------------------------------ follow-ups

const DAY = 86_400_000;
async function onceFor(userId: string, kind: string, ref: string) {
  const r = await run("INSERT OR IGNORE INTO notifications_sent (user_id, kind, ref, sent_at) VALUES (?, ?, ?, ?)", userId, kind, ref, Date.now());
  return (r.meta.changes ?? 0) > 0;
}

/**
 * Reminders for people who joined through a campaign page, one of each at most, a day after the step
 * stalled and within two weeks. Sent only with marketing consent (the templates are consented ones, so
 * sendEmail also checks), and never after the person has moved on: a lesson started stops the first,
 * a lesson completed stops the second, and an enrolment stops both. Later steps use the Academy's
 * existing sequences: free lesson completed but not enrolled, and checkout started but not paid.
 */
export async function campaignFollowUps(limit = 200) {
  const { sendEmail } = await import("./email");
  const t = Date.now();
  const invite = await all<{ user_id: string; email: string; name: string; slug: string; variant: string; config_json: string; template: string | null }>(
    `SELECT m.user_id, u.email, u.name, c.slug, m.variant, c.config_json, c.template
     FROM campaign_members m JOIN users u ON u.id = m.user_id JOIN campaigns c ON c.id = m.campaign_id
     WHERE m.joined_at <= ? AND m.joined_at > ? AND u.status = 'active' AND u.marketing_opt_in = 1
       AND NOT EXISTS (SELECT 1 FROM free_lesson_attempts f WHERE f.user_id = m.user_id)
       AND NOT EXISTS (SELECT 1 FROM enrolments e WHERE e.user_id = m.user_id)
     LIMIT ?`, t - DAY, t - 14 * DAY, limit,
  );
  const resume = await all<{ user_id: string; email: string; name: string; slug: string; variant: string; state_json: string }>(
    `SELECT m.user_id, u.email, u.name, c.slug, m.variant, f.state_json
     FROM campaign_members m JOIN users u ON u.id = m.user_id JOIN campaigns c ON c.id = m.campaign_id
     JOIN free_lesson_attempts f ON f.user_id = m.user_id AND f.completed_at IS NULL
     WHERE f.updated_at <= ? AND f.started_at > ? AND u.status = 'active' AND u.marketing_opt_in = 1
       AND NOT EXISTS (SELECT 1 FROM free_lesson_attempts f2 WHERE f2.user_id = m.user_id AND f2.completed_at IS NOT NULL)
       AND NOT EXISTS (SELECT 1 FROM enrolments e WHERE e.user_id = m.user_id)
     LIMIT ?`, t - DAY, t - 14 * DAY, limit,
  );
  const { LESSON } = await import("./free-lesson");
  const { appUrl } = await import("./env");
  let sent = 0;
  for (const r of invite) {
    if (!(await onceFor(r.user_id, "campaign-followup", "invite"))) continue;
    const cfg = configOf(r);
    const res = await sendEmail("campaign-lesson-invite", r.email, { name: r.name.split(" ")[0] ?? r.name, minutes: LESSON.estimatedMinutes, partner: cfg.partner.name, url: appUrl(`/first-day?cx=${encodeURIComponent(`${r.slug}~${r.variant}`)}`) }, r.user_id);
    if (res.status !== "suppressed") sent++;
  }
  for (const r of resume) {
    if (!(await onceFor(r.user_id, "campaign-followup", "resume"))) continue;
    const st = parseJson<{ ex?: Record<string, { done?: boolean }> }>(r.state_json, {});
    const res = await sendEmail("campaign-lesson-resume", r.email, { name: r.name.split(" ")[0] ?? r.name, done: EXERCISES.filter((e) => st.ex?.[e]?.done).length, exercises: EXERCISES.length, url: appUrl("/first-day") }, r.user_id);
    if (res.status !== "suppressed") sent++;
  }
  return { candidates: invite.length + resume.length, sent };
}
