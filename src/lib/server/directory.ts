import { all, first, parseJson, run } from "./db";
import { getMemberStatus } from "./status";
import { getSettings, type Settings } from "./settings";
import { crockford } from "./crypto";

export interface EmploymentEntry { role: string; organisation: string; from: string; to: string; summary: string }

export interface ProfileRow {
  user_id: string;
  slug: string;
  display_name: string;
  headline: string | null;
  years_experience: number;
  location: string | null;
  bio: string | null;
  photo_key: string | null;
  experience_summary: string | null;
  employment_json: string;
  practice_areas_json: string;
  software_json: string;
  skills_json: string;
  qualifications_json: string;
  languages_json: string;
  availability: string | null;
  hourly_rate_pence: number | null;
  listed: number;
  show_name_on_verification: number;
  hidden_by_admin: number;
  tier: "free" | "certified" | "active";
  credential_id: string | null;
  verified_until: number | null;
  revalidated_at: number | null;
  created_at: number;
  updated_at: number;
}

export const PRACTICE_AREAS = [
  "Litigation and dispute resolution", "Corporate and commercial", "Residential conveyancing", "Commercial property",
  "Employment", "Private client (wills, probate, trusts)", "Family", "Intellectual property", "Immigration",
  "Banking and finance", "Regulatory", "Criminal", "Personal injury and clinical negligence", "Insolvency",
];
export const SOFTWARE = [
  "Microsoft Outlook", "Microsoft Word", "Microsoft Excel", "Microsoft Teams", "SharePoint", "Clio", "LEAP", "Actionstep",
  "NetDocuments", "iManage", "Other practice management systems", "E-signature platforms", "PDF and bundling tools",
];
/** "£35 an hour", "£37.50 an hour". */
export const formatHourlyRate = (pence: number) => `£${(pence / 100).toFixed(pence % 100 ? 2 : 0)} an hour`;
/** Parse a pounds amount typed by a member into pence: £15 to £500 an hour, to the penny. Blank → null. */
export function parseHourlyRate(v: unknown): number | null | "invalid" {
  const s = String(v ?? "").trim().replace(/^£/, "").replace(/,/g, "");
  if (!s) return null;
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(s)) return "invalid";
  const pence = Math.round(Number(s) * 100);
  return pence >= 1500 && pence <= 50000 ? pence : "invalid";
}

export const AVAILABILITY = ["Available now", "Available from a future date", "Part-time / limited availability", "Not currently available"];

export function slugify(name: string): string {
  return name.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "professional";
}

export async function ensureProfile(userId: string, name: string, years: number, listed: boolean) {
  const existing = await first("SELECT user_id FROM profiles WHERE user_id = ?", userId);
  if (existing) return;
  const slug = `${slugify(name)}-${crockford(5).toLowerCase()}`;
  const t = Date.now();
  await run(
    "INSERT INTO profiles (user_id, slug, display_name, years_experience, listed, listing_consent_at, created_at, updated_at, search_text) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    userId, slug, name, years, listed ? 1 : 0, listed ? t : null, t, t, name.toLowerCase(),
  );
}

/** Recompute the denormalised directory tier after any certification / membership change. */
export async function refreshProfileTier(userId: string) {
  const st = await getMemberStatus(userId);
  await run(
    "UPDATE profiles SET tier = ?, credential_id = ?, verified_until = ?, revalidated_at = ?, updated_at = updated_at WHERE user_id = ?",
    st.tier, st.certificate?.credential_id ?? null, st.activeVerified ? st.verificationValidUntil : null, st.lastRevalidatedAt, userId,
  );
  return st;
}

export function features(settings: Settings, tier: ProfileRow["tier"]): Set<string> {
  return new Set(settings.entitlements[tier] ?? settings.entitlements.free);
}

export interface PublicProfile {
  slug: string;
  name: string;
  tier: ProfileRow["tier"];
  years: number;
  headline?: string;
  location?: string;
  bio?: string;
  photoUrl?: string;
  experienceSummary?: string;
  employment?: EmploymentEntry[];
  practiceAreas?: string[];
  software?: string[];
  skills?: string[];
  qualifications?: string[];
  languages?: string[];
  availability?: string;
  /** Self-declared hourly rate in pence (GBP), certified profiles only. */
  hourlyRatePence?: number;
  credentialId?: string;
  verifiedUntil?: number;
  revalidatedAt?: number;
  enquiry: boolean;
  priority: boolean;
}

export function toPublic(p: ProfileRow, settings: Settings): PublicProfile {
  const f = features(settings, p.tier);
  const has = (k: string) => f.has(k);
  const arr = (s: string) => parseJson<string[]>(s, []).filter(Boolean);
  return {
    slug: p.slug,
    name: p.display_name,
    tier: p.tier,
    years: p.years_experience,
    headline: has("headline") ? p.headline ?? undefined : undefined,
    location: has("location") ? p.location ?? undefined : undefined,
    bio: has("bio") ? p.bio ?? undefined : undefined,
    photoUrl: has("photo") && p.photo_key ? `/media/photo/${p.photo_key}` : undefined,
    experienceSummary: has("experienceSummary") ? p.experience_summary ?? undefined : undefined,
    employment: has("employment") ? parseJson<EmploymentEntry[]>(p.employment_json, []) : undefined,
    practiceAreas: has("practiceAreas") ? arr(p.practice_areas_json) : undefined,
    software: has("software") ? arr(p.software_json) : undefined,
    skills: has("skills") ? arr(p.skills_json) : undefined,
    qualifications: has("qualifications") ? arr(p.qualifications_json) : undefined,
    languages: has("languages") ? arr(p.languages_json) : undefined,
    availability: has("availability") ? p.availability ?? undefined : undefined,
    hourlyRatePence: has("hourlyRate") && p.hourly_rate_pence ? p.hourly_rate_pence : undefined,
    credentialId: has("certification") ? p.credential_id ?? undefined : undefined,
    verifiedUntil: has("activeBadge") && p.tier === "active" ? p.verified_until ?? undefined : undefined,
    revalidatedAt: has("revalidationDate") && p.tier === "active" ? p.revalidated_at ?? undefined : undefined,
    enquiry: has("enquiry"),
    priority: has("priorityListing"),
  };
}

/**
 * Member-written text a profile needs before search engines may index it (headline, bio,
 * experience summary and employment summaries together). Thinner certified profiles stay public
 * but noindex, so the directory does not put large numbers of near-empty pages into search results.
 */
export const MIN_INDEXABLE_PROFILE_TEXT = 300;

/** Whether a public profile may be indexed: ALA Certified or Active ALA Certified, with substantial content. */
export function profileIndexable(p: PublicProfile): boolean {
  if (p.tier === "free" || !p.credentialId) return false;
  const text = [p.headline, p.bio, p.experienceSummary, ...(p.employment ?? []).map((e) => e.summary)].filter(Boolean).join(" ");
  return text.replace(/\s+/g, " ").trim().length >= MIN_INDEXABLE_PROFILE_TEXT;
}

export async function getPublicProfile(slug: string) {
  const p = await first<ProfileRow>("SELECT * FROM profiles WHERE slug = ? AND listed = 1 AND hidden_by_admin = 0", slug);
  if (!p) return null;
  const owner = await first<{ status: string }>("SELECT status FROM users WHERE id = ?", p.user_id);
  if (owner?.status !== "active") return null;
  return { row: p, view: toPublic(p, await getSettings()) };
}

export interface DirectoryQuery { q?: string; tier?: string; area?: string; software?: string; availability?: string; location?: string; page?: number }

export async function searchDirectory(qy: DirectoryQuery) {
  const settings = await getSettings();
  const where = ["p.listed = 1", "p.hidden_by_admin = 0", "u.status = 'active'"];
  const params: unknown[] = [];
  if (qy.q) {
    // Free profiles only expose their name, so free-text search must not match hidden fields.
    const like = `%${qy.q.toLowerCase().replace(/[%_]/g, "")}%`;
    where.push("((p.tier != 'free' AND p.search_text LIKE ?) OR (p.tier = 'free' AND lower(p.display_name) LIKE ?))");
    params.push(like, like);
  }
  if (qy.location) {
    const freeLoc = features(settings, "free").has("location");
    where.push(`lower(p.location) LIKE ?${freeLoc ? "" : " AND p.tier != 'free'"}`);
    params.push(`%${qy.location.toLowerCase().replace(/[%_]/g, "")}%`);
  }
  if (qy.tier === "certified") where.push("p.tier IN ('certified','active')");
  if (qy.tier === "active") where.push("p.tier = 'active'");
  if (qy.area) {
    where.push("p.practice_areas_json LIKE ? AND p.tier != 'free'");
    params.push(`%${JSON.stringify(qy.area).slice(1, -1)}%`);
  }
  if (qy.software) {
    where.push("p.software_json LIKE ? AND p.tier != 'free'");
    params.push(`%${JSON.stringify(qy.software).slice(1, -1)}%`);
  }
  if (qy.availability) {
    where.push("p.availability = ? AND p.tier != 'free'");
    params.push(qy.availability);
  }
  const perPage = 12;
  const page = Math.max(1, Math.min(500, qy.page ?? 1));
  const w = where.join(" AND ");
  const total = (await first<{ n: number }>(`SELECT COUNT(*) AS n FROM profiles p JOIN users u ON u.id = p.user_id WHERE ${w}`, ...params))?.n ?? 0;
  const rows = await all<ProfileRow>(
    `SELECT p.* FROM profiles p JOIN users u ON u.id = p.user_id WHERE ${w}
     ORDER BY CASE p.tier WHEN 'active' THEN 0 WHEN 'certified' THEN 1 ELSE 2 END, ${SURNAME} COLLATE NOCASE ASC, trim(p.display_name) COLLATE NOCASE ASC, p.slug ASC LIMIT ? OFFSET ?`,
    ...params, perPage, (page - 1) * perPage,
  );
  return { total, page, pages: Math.max(1, Math.ceil(total / perPage)), results: rows.map((r) => toPublic(r, settings)) };
}

/** Last word of the profile name (the surname), for alphabetical ordering within each directory tier. */
const SURNAME = "substr(trim(p.display_name), length(rtrim(trim(p.display_name), replace(trim(p.display_name), ' ', ''))) + 1)";

export function buildSearchText(p: { display_name: string; headline?: string | null; location?: string | null; bio?: string | null; skills?: string[]; practiceAreas?: string[]; software?: string[] }) {
  return [p.display_name, p.headline, p.location, p.bio, ...(p.skills ?? []), ...(p.practiceAreas ?? []), ...(p.software ?? [])]
    .filter(Boolean)
    .join(" ")
    .toLowerCase()
    .slice(0, 4000);
}
