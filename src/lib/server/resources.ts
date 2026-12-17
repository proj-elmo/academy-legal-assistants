/**
 * Marketing resource library for affiliates and partners.
 *
 * `ensureDefaultResources()` seeds a starter library into `marketing_resources` by fixed ids (insert-only,
 * so an administrator's later edits or archiving are never overwritten). Text resources hold tokens that
 * are filled in at render time, so prices always come from settings and links carry the reader's own code:
 *
 *   {{certification}} {{complete}} {{instalment}} {{instalments}} {{monthly}} {{annual}}  — prices from getSettings()
 *   {{link}}  {{link:/first-day}}                                                          — the reader's referral link
 *   {{code}}  {{guidelines}}  {{site}}                                                     — referral code, guidelines URL, site host
 *
 * Every piece of copy must pass `claimIssues` (no prohibited claims), carry affiliate-disclosure wording
 * where it is meant for publication, and describe ALA certification as a private professional credential.
 */
import { all, batch, first } from "./db";
import { getSettings, type Settings } from "./settings";
import { fmtMoney } from "./time";
import { claimIssues } from "../engine/commission";

export type ResourceCategory = "brand" | "banner" | "social" | "email" | "newsletter" | "caption" | "campaign" | "description" | "guidelines" | "faq";

export interface ResourceRow {
  id: string; partner_id: string | null; audience: string; category: ResourceCategory; title: string; kind: "image" | "text" | "file" | "page";
  width: number | null; height: number | null; channel: string | null; body: string | null; path: string | null; media_key: string | null;
  status: string; sort: number; created_at: number; updated_at: number;
}

export const RESOURCE_CATEGORIES: { id: ResourceCategory; label: string; blurb: string }[] = [
  { id: "brand", label: "Brand assets", blurb: "The Academy emblem, logo and wordmark. Use them unaltered, on plain backgrounds, with clear space around them." },
  { id: "banner", label: "Banners", blurb: "Website and newsletter banners, generated with your referral code." },
  { id: "social", label: "Social graphics", blurb: "Square, story and feed graphics for LinkedIn and Instagram." },
  { id: "caption", label: "Social captions", blurb: "Short posts for LinkedIn, Instagram and X. Each includes disclosure wording: keep it." },
  { id: "email", label: "Email templates", blurb: "Emails to people who have asked to hear from you. Never send to bought or scraped lists." },
  { id: "newsletter", label: "Newsletter copy", blurb: "Blocks to drop into your own newsletter." },
  { id: "campaign", label: "Suggested campaigns", blurb: "Campaign ideas with a suggested campaign identifier for your links." },
  { id: "description", label: "Product descriptions", blurb: "Accurate descriptions of what the Academy offers. Prices are always current." },
  { id: "guidelines", label: "Guidelines", blurb: "What you may and may not say, and how to disclose that you earn commission." },
  { id: "faq", label: "FAQ", blurb: "Straight answers to the questions your audience is likely to ask." },
];

export const CHANNEL_LABELS: Record<string, string> = {
  website: "Website", newsletter: "Newsletter", linkedin: "LinkedIn", instagram: "Instagram", x: "X", email: "Email", print: "Print",
};

/** Generated promotional graphics. Served by /partner-assets/<id>.svg (see that route). */
export const ASSET_SIZES = [
  { id: "leaderboard", label: "Website leaderboard", width: 728, height: 90, channel: "website", category: "banner" as const },
  { id: "mpu", label: "Website MPU", width: 300, height: 250, channel: "website", category: "banner" as const },
  { id: "newsletter", label: "Newsletter header", width: 600, height: 200, channel: "newsletter", category: "banner" as const },
  { id: "linkedin", label: "LinkedIn feed", width: 1200, height: 627, channel: "linkedin", category: "social" as const },
  { id: "square", label: "Instagram square", width: 1080, height: 1080, channel: "instagram", category: "social" as const },
  { id: "story", label: "Instagram story", width: 1080, height: 1920, channel: "instagram", category: "social" as const },
];
export type AssetSizeId = (typeof ASSET_SIZES)[number]["id"];

/** Two messages per size: the certification (deep green) and the free lesson (ivory). */
export const ASSET_VARIANTS = [
  { id: "certification", label: "ALA Certification" },
  { id: "free-lesson", label: "Free lesson" },
] as const;
export type AssetVariantId = (typeof ASSET_VARIANTS)[number]["id"];

const DISCLOSURE = "Disclosure: this is an affiliate link. I may earn a commission if you enrol through it, at no extra cost to you.";
const CREDENTIAL_NOTE = "ALA Certification is a private professional credential awarded by the Academy of Legal Assistants. It is not issued or regulated by any regulator or government body, and it does not confer solicitor status.";

interface Seed { id: string; category: ResourceCategory; title: string; kind: ResourceRow["kind"]; channel?: string; width?: number; height?: number; body?: string; path?: string; audience?: string }

/** The starter library. Copy is checked by tests/unit/resources.test.ts. */
export function defaultResources(): Seed[] {
  const s: Seed[] = [];
  // ---------------------------------------------------------------- brand
  s.push(
    { id: "res-brand-emblem", category: "brand", title: "Emblem (SVG)", kind: "image", path: "/brand/emblem.svg", width: 64, height: 64, channel: "website" },
    { id: "res-brand-logo", category: "brand", title: "Logo (SVG)", kind: "image", path: "/brand/logo.svg", channel: "website" },
    { id: "res-brand-wordmark", category: "brand", title: "Wordmark (SVG)", kind: "image", path: "/brand/wordmark.svg", channel: "website" },
    {
      id: "res-brand-rules", category: "brand", title: "Using the Academy's brand", kind: "text",
      body: "Use the emblem, logo and wordmark exactly as supplied: do not recolour, stretch, crop, animate or add effects. Keep clear space around them of at least half the emblem's height. Colours: deep green #14261F, ivory #F7F3EA, gold #9A7A2E. Do not combine Academy marks with your own logo in a way that suggests you are the Academy, a partner of it, or that it endorses you. Do not use the marks in domain names, social handles or paid search ads.",
    },
  );
  // ---------------------------------------------------------------- generated graphics
  for (const size of ASSET_SIZES) for (const v of ASSET_VARIANTS) {
    s.push({
      id: `res-asset-${size.id}-${v.id}`, category: size.category, title: `${size.label} · ${v.label}`, kind: "image",
      path: `/partner-assets/${size.id}-${v.id}.svg`, width: size.width, height: size.height, channel: size.channel,
    });
  }
  // ---------------------------------------------------------------- social captions
  s.push(
    {
      id: "res-cap-linkedin-cert", category: "caption", title: "LinkedIn · ALA Certification", kind: "text", channel: "linkedin",
      body: `If you support solicitors in England and Wales, the Academy of Legal Assistants has an online, self-paced programme built around the work legal assistants actually do: file management, client care, confidentiality, AML basics, deadlines and practice-area procedure, with practical law-firm simulations along the way.\n\nIt leads to ALA Certification, a private professional credential with a public verification page. It is the Academy's own credential rather than one issued by a regulator, and the Academy is clear about that.\n\nYou can try the free lesson first: {{link:/first-day}}\n\n${DISCLOSURE}`,
    },
    {
      id: "res-cap-linkedin-free", category: "caption", title: "LinkedIn · Free lesson", kind: "text", channel: "linkedin",
      body: `What does a first day at a law firm actually involve? The Academy of Legal Assistants has a free interactive lesson that walks you through one: the inbox, a document check, a client call and a short quiz, with a personal report at the end.\n\nIt takes under an hour and needs no payment details: {{link:/first-day}}\n\n${DISCLOSURE}`,
    },
    {
      id: "res-cap-instagram", category: "caption", title: "Instagram · Free lesson", kind: "text", channel: "instagram",
      body: `Thinking about working as a legal assistant? Try "Your First Day at a Law Firm", a free interactive lesson from the Academy of Legal Assistants. Link in bio.\n\n#ad #affiliate #legalassistant #lawfirm #legalcareers\n\n${DISCLOSURE}`,
    },
    {
      id: "res-cap-x", category: "caption", title: "X · Free lesson", kind: "text", channel: "x",
      body: "Try a free first day at a law firm: an interactive lesson for aspiring and new legal assistants from the Academy of Legal Assistants. #ad {{link:/first-day}}",
    },
    {
      id: "res-cap-x-cert", category: "caption", title: "X · ALA Certification", kind: "text", channel: "x",
      body: "Online, self-paced training for legal assistants in England and Wales, leading to ALA Certification (a private professional credential). From {{certification}}. #ad {{link:/qualification}}",
    },
  );
  // ---------------------------------------------------------------- email templates
  s.push(
    {
      id: "res-email-intro", category: "email", title: "Email · Introducing the Academy", kind: "text", channel: "email",
      body: `Subject: A practical course for legal assistants\n\nHi [first name],\n\nYou mentioned you were interested in working as a legal assistant, so I wanted to share something I recommend: the Academy of Legal Assistants.\n\nIt is an online, self-paced programme for people who support solicitors in England and Wales. It covers the day-to-day work (file management, client care, confidentiality, deadlines and the main practice areas) and includes practical simulations of real law-firm tasks. It leads to ALA Certification.\n\n${CREDENTIAL_NOTE}\n\nThere is a free lesson you can try first, with no payment details needed: {{link:/first-day}}\n\nCertification is {{certification}}, or ALA Complete (certification with a year of membership and CPD access) is {{complete}}, which can be paid in {{instalments}} interest-free instalments of {{instalment}}.\n\nBest wishes,\n[your name]\n\n${DISCLOSURE}`,
    },
    {
      id: "res-email-followup", category: "email", title: "Email · Follow-up after the free lesson", kind: "text", channel: "email",
      body: `Subject: How did your first day go?\n\nHi [first name],\n\nIf you tried the Academy's free lesson, you will have seen how it works: short, practical tasks marked straight away, with explanations.\n\nThe full programme has 20 modules, graded assessments, simulations and a final certification exam. You can see the curriculum here: {{link:/curriculum}}\n\nAs always, choose what suits you. Ask me if you have any questions.\n\n[your name]\n\n${DISCLOSURE}`,
    },
  );
  // ---------------------------------------------------------------- newsletter
  s.push(
    {
      id: "res-news-block", category: "newsletter", title: "Newsletter block · Recommended course", kind: "text", channel: "newsletter",
      body: `Recommended: Academy of Legal Assistants\n\nAn online, self-paced programme for legal assistants in England and Wales, covering the everyday work of supporting solicitors, with practical law-firm simulations and a final examination leading to ALA Certification. ${CREDENTIAL_NOTE}\n\nStart with the free lesson: {{link:/first-day}}\n\n${DISCLOSURE}`,
    },
    {
      id: "res-news-short", category: "newsletter", title: "Newsletter · One-line mention", kind: "text", channel: "newsletter",
      body: "New to legal support work? The Academy of Legal Assistants has a free interactive lesson, Your First Day at a Law Firm: {{link:/first-day}} (affiliate link: I may earn a commission if you later enrol).",
    },
  );
  // ---------------------------------------------------------------- campaigns
  s.push(
    {
      id: "res-camp-free-lesson", category: "campaign", title: "Campaign · Free lesson first", kind: "text",
      body: "Suggested campaign identifier: free-lesson\n\nLead with the free lesson rather than the price. Point links at the free lesson destination, use the free lesson banner, and follow up a week later with the newsletter block for those who opted in to hear from you. People who try the lesson first are better placed to decide whether the programme suits them.",
    },
    {
      id: "res-camp-career-change", category: "campaign", title: "Campaign · Career changers", kind: "text",
      body: "Suggested campaign identifier: career-change\n\nFor audiences considering a move into legal support work. Explain what a legal assistant does day to day and link to the curriculum. Be careful with outcomes: do not suggest the programme guarantees a job, a salary or a promotion.",
    },
    {
      id: "res-camp-new-year", category: "campaign", title: "Campaign · New year, new skills", kind: "text",
      body: "Suggested campaign identifier: new-year\n\nA January post and newsletter feature about building practical skills. Mention that ALA Complete can be paid in {{instalments}} interest-free monthly instalments of {{instalment}}. Use a separate campaign identifier for each channel (for example new-year-linkedin, new-year-email) to compare them in Performance.",
    },
  );
  // ---------------------------------------------------------------- descriptions
  s.push(
    {
      id: "res-desc-certification", category: "description", title: "ALA Certification", kind: "text",
      body: `ALA Certification (ALA Certified Legal Assistant) is the Academy of Legal Assistants' professional programme for people who support solicitors and law firms in England and Wales. It is studied online and at your own pace across 20 modules, assessed through graded module assessments, practical law-firm simulations and a final certification examination. Successful candidates receive a credential with a unique ID and a public verification page. Price: {{certification}}, one-off.\n\n${CREDENTIAL_NOTE}`,
    },
    {
      id: "res-desc-complete", category: "description", title: "ALA Complete", kind: "text",
      body: "ALA Complete combines ALA Certification with membership of the Academy, including access to annual CPD units, for the first year after certification. Price: {{complete}}, or {{instalments}} interest-free monthly instalments of {{instalment}}.",
    },
    {
      id: "res-desc-membership", category: "description", title: "Membership and CPD", kind: "text",
      body: "Academy membership gives certified legal assistants access to short CPD units and keeps their Active ALA Certified status current through annual CPD. Membership is {{monthly}} a month or {{annual}} a year. The Academy's CPD programme is its own internal standard; it is not accredited by any regulator or professional body.",
    },
    {
      id: "res-desc-free-lesson", category: "description", title: "Free lesson: Your First Day at a Law Firm", kind: "text",
      body: "A free, interactive lesson that takes you through a first day as a legal assistant: orientation, an inbox to triage, a document to check, a client call and a short quiz, with a personal report at the end. No payment details are needed.",
    },
  );
  // ---------------------------------------------------------------- guidelines
  s.push(
    { id: "res-guidelines-page", category: "guidelines", title: "Affiliate advertising guidelines", kind: "page", path: "/affiliates/guidelines" },
    {
      id: "res-guidelines-disclosure", category: "guidelines", title: "Disclosure wording", kind: "text",
      body: `Always make it clear, before someone clicks, that you may earn a commission. Use wording such as:\n\n"${DISCLOSURE}"\n\nOn social media, add #ad at the start of the post as well. Do not hide disclosures in a bio, behind "see more" or in hashtags alone.`,
    },
    {
      id: "res-guidelines-claims", category: "guidelines", title: "Claims you must not make", kind: "text",
      body: "Do not say or imply that the programme guarantees a job, interview, income or promotion; that it is accredited, approved, endorsed or regulated by the SRA, CILEx, Ofqual, the Law Society or any government body; or that it is the same as a degree, the SQE or any other qualification. Do not describe ALA Certification as a route to becoming a solicitor. Do not invent statistics or testimonials, bid on the Academy's name in paid search, or offer cashback or incentives that are not agreed in writing.",
    },
  );
  // ---------------------------------------------------------------- FAQ
  s.push(
    {
      id: "res-faq-what", category: "faq", title: "What is ALA Certification?", kind: "text",
      body: `It is the credential awarded by the Academy of Legal Assistants to people who complete its programme and pass its final examination. ${CREDENTIAL_NOTE}`,
    },
    {
      id: "res-faq-cost", category: "faq", title: "How much does it cost?", kind: "text",
      body: "ALA Certification is {{certification}}. ALA Complete is {{complete}}, or {{instalments}} interest-free monthly instalments of {{instalment}}. The free lesson costs nothing. Current prices are always on the pricing page: {{link:/pricing}}",
    },
    {
      id: "res-faq-who", category: "faq", title: "Who is it for?", kind: "text",
      body: "People who support solicitors and law firms in England and Wales, or who want to: new and aspiring legal assistants, legal secretaries and administrators, and career changers. It does not lead to qualification as a solicitor, chartered legal executive or barrister.",
    },
    {
      id: "res-faq-commission", category: "faq", title: "How does my commission work?", kind: "text",
      body: "You earn commission on eligible enrolments made through your referral link or promotional code within the attribution window. Commission is held for a period to allow for refunds, then approved and paid monthly once your approved balance reaches the payout threshold. Your current rate and dates are on your affiliate dashboard.",
      audience: "affiliate",
    },
  );
  return s;
}

let seeded = false;

/** Seed the starter library (insert-only by fixed id). Cheap after the first call in an isolate. */
export async function ensureDefaultResources() {
  if (seeded) return;
  const seeds = defaultResources();
  const have = await first<{ n: number }>(`SELECT COUNT(*) AS n FROM marketing_resources WHERE id IN (${seeds.map(() => "?").join(",")})`, ...seeds.map((x) => x.id));
  if ((have?.n ?? 0) < seeds.length) {
    const t = Date.now();
    await batch(seeds.map((r, i) => [
      `INSERT OR IGNORE INTO marketing_resources (id, partner_id, audience, category, title, kind, width, height, channel, body, path, media_key, status, sort, created_at, updated_at)
       VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'published', ?, ?, ?)`,
      r.id, r.audience ?? "all", r.category, r.title, r.kind, r.width ?? null, r.height ?? null, r.channel ?? null, r.body ?? null, r.path ?? null, i, t, t,
    ] as [string, ...unknown[]]));
  }
  seeded = true;
}

/** Published resources visible to an audience (affiliate | organisation), including ones for this partner only. */
export async function listResources(audience: "affiliate" | "organisation", partnerId: string | null): Promise<ResourceRow[]> {
  await ensureDefaultResources();
  return all<ResourceRow>(
    `SELECT * FROM marketing_resources WHERE status = 'published' AND (audience = 'all' OR audience = ?) AND (partner_id IS NULL OR partner_id = ?)
     ORDER BY category, sort, title`,
    audience, partnerId,
  );
}

export interface RenderVars { code: string; origin: string; settings: Settings }

/** Values for the price tokens, always from current settings. */
export function priceTokens(s: Settings): Record<string, string> {
  const m = (p: number) => fmtMoney(p, s.pricing.currency);
  const n = Math.max(1, s.pricing.completeInstalments);
  return {
    certification: m(s.pricing.certificationPence),
    complete: m(s.pricing.completePence),
    instalments: String(n),
    instalment: m(Math.ceil(s.pricing.completePence / n)),
    monthly: m(s.pricing.monthlyPence),
    annual: m(s.pricing.annualPence),
  };
}

/** Fill a resource body's tokens for one reader. Unknown tokens are left visible so they are noticed. */
export function renderResourceText(body: string, v: RenderVars): string {
  const prices = priceTokens(v.settings);
  const link = (to: string) => {
    const u = new URL(`/r/${encodeURIComponent(v.code)}`, v.origin);
    if (to && to !== "/") u.searchParams.set("to", to);
    return u.toString();
  };
  return body.replace(/\{\{\s*([a-z]+)(?::([^}\s]+))?\s*\}\}/g, (all, key: string, arg?: string) => {
    if (key in prices) return prices[key];
    if (key === "link") return link(arg ?? "/");
    if (key === "code") return v.code;
    if (key === "guidelines") return new URL("/affiliates/guidelines", v.origin).toString();
    if (key === "site") return new URL(v.origin).host;
    return all;
  });
}

/** Prohibited-claim check across the starter library (used by tests and the admin editor). */
export function libraryIssues(): { id: string; issues: string[] }[] {
  return defaultResources()
    .map((r) => ({ id: r.id, issues: claimIssues(`${r.title}\n${r.body ?? ""}`) }))
    .filter((x) => x.issues.length > 0);
}
