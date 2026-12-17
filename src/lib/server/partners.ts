/**
 * Affiliate and institutional partner accounts: applications, verification, risk review, approval,
 * team roles and permissions. Attribution lives in referrals.ts, money in commissions.ts.
 *
 * Affiliates and organisations share the `partners` table (kind distinguishes them) and are reached
 * through a user account: one person can be a learner, an affiliate and a member of an organisation.
 */
import { all, batch, first, parseJson, run } from "./db";
import { appUrl } from "./env";
import { newId, randomToken, sha256Hex } from "./crypto";
import { sendEmail } from "./email";
import { audit, clean, isValidEmail } from "./security";
import { getSettings, type Settings } from "./settings";
import { track } from "./analytics";
import { applicationRisk, type PartnerTerms, type ProgrammeDefaults } from "../engine/commission";

export type PartnerKind = "affiliate" | "organisation";
export type PartnerStatus = "unverified" | "pending" | "active" | "suspended" | "rejected" | "closed";
export type PartnerRole = "owner" | "admin" | "marketer" | "analyst" | "group-manager";

export interface PartnerRow {
  id: string; kind: PartnerKind; name: string; slug: string | null; code: string; status: PartnerStatus;
  contact_email: string; country: string | null; website: string | null; channel: string | null; audience_type: string | null;
  methods: string | null; org_type: string | null; risk_score: number; risk_flags_json: string | null; tier: string | null;
  commission_bps: number | null; terms_json: string | null; terms_version: string | null; terms_accepted_at: number | null;
  email_verified_at: number | null; approved_at: number | null; approved_by: string | null; status_reason: string | null;
  payout_method: string | null; payout_details_json: string | null; branding_json: string | null; branding_approved_at: number | null;
  marketing_consent_at: number | null; verify_token_hash: string | null; created_at: number; updated_at: number;
}

/** What each organisation role may do. Owners and admins manage the team; analysts only read reports. */
export const ROLE_PERMISSIONS: Record<PartnerRole, string[]> = {
  owner: ["view", "links", "campaigns", "reports", "commission", "team", "groups", "payout-details", "branding"],
  admin: ["view", "links", "campaigns", "reports", "commission", "team", "groups", "branding"],
  marketer: ["view", "links", "campaigns", "reports"],
  analyst: ["view", "reports", "commission"],
  "group-manager": ["view", "groups"],
};
export const can = (role: PartnerRole | null | undefined, perm: string) => !!role && ROLE_PERMISSIONS[role]?.includes(perm);

export const AUDIENCE_TYPES = [
  "Legal careers content", "Professional blog or publication", "Newsletter", "Career coaching", "Recruitment",
  "Legal education website", "Student society", "Professional community", "Virtual assistant community", "Social media", "Independent educator", "Other",
];
export const ORG_TYPES: { id: string; label: string }[] = [
  { id: "cpd", label: "CPD or professional training provider" },
  { id: "professional-body", label: "Professional or membership body" },
  { id: "marketplace", label: "Education marketplace" },
  { id: "recruitment", label: "Recruitment organisation" },
  { id: "publication", label: "Legal careers publication" },
  { id: "university", label: "University or college" },
  { id: "community", label: "Professional community" },
  { id: "legaltech", label: "Legal technology company" },
  { id: "other", label: "Other" },
];

export const programmeDefaults = (s: Settings): ProgrammeDefaults => ({
  standardPercent: s.affiliates.standardPercent, maxPercent: s.affiliates.maxPercent, tiers: s.affiliates.tiers,
  attributionDays: s.affiliates.attributionDays, payoutThresholdPence: s.affiliates.payoutThresholdPence, holdDays: s.affiliates.holdDays,
  renewalPercent: s.affiliates.renewalPercent, membershipPercent: s.affiliates.membershipPercent, vatRatePercent: s.affiliates.vatRatePercent,
});

export const partnerTerms = (p: Pick<PartnerRow, "terms_json">): PartnerTerms => parseJson<PartnerTerms>(p.terms_json, {});

/** Effective attribution window, threshold and hold for a partner (organisation terms override programme defaults). */
export async function effectiveTerms(p: Pick<PartnerRow, "terms_json" | "kind">) {
  const s = await getSettings();
  const t = p.kind === "organisation" ? partnerTerms(p) : {};
  return {
    attributionDays: t.attributionDays ?? s.affiliates.attributionDays,
    payoutThresholdPence: t.payoutThresholdPence ?? s.affiliates.payoutThresholdPence,
    holdDays: t.holdDays ?? s.affiliates.holdDays,
    payoutSchedule: t.payoutSchedule ?? "monthly",
  };
}

// ------------------------------------------------------------------ lookups

export const getPartner = (id: string) => first<PartnerRow>("SELECT * FROM partners WHERE id = ?", id);
export const partnerByCode = (code: string) => first<PartnerRow>("SELECT * FROM partners WHERE code = ? COLLATE NOCASE", code.trim());
export const partnerBySlug = (slug: string) => first<PartnerRow>("SELECT * FROM partners WHERE slug = ?", slug);

/** The partner accounts a user belongs to, with their role. */
export async function membershipsFor(userId: string) {
  return all<PartnerRow & { role: PartnerRole }>(
    "SELECT p.*, m.role FROM partner_members m JOIN partners p ON p.id = m.partner_id WHERE m.user_id = ? ORDER BY p.kind, p.created_at",
    userId,
  );
}

export async function affiliateFor(userId: string) {
  return first<PartnerRow & { role: PartnerRole }>(
    "SELECT p.*, m.role FROM partner_members m JOIN partners p ON p.id = m.partner_id WHERE m.user_id = ? AND p.kind = 'affiliate' ORDER BY p.created_at LIMIT 1",
    userId,
  );
}

/** Role of a user in a partner account, or null. Site administrators are treated as owners. */
export async function roleIn(partnerId: string, user: { id: string; role: string }): Promise<PartnerRole | null> {
  if (user.role === "admin") return "owner";
  const m = await first<{ role: PartnerRole }>("SELECT role FROM partner_members WHERE partner_id = ? AND user_id = ?", partnerId, user.id);
  return m?.role ?? null;
}

/** True when the user is a member of the partner (used to block self-referral). */
export async function isMember(partnerId: string, userId: string) {
  return !!(await first("SELECT 1 FROM partner_members WHERE partner_id = ? AND user_id = ?", partnerId, userId));
}

// ------------------------------------------------------------------ codes and slugs

const ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function randomCode(n: number) {
  const b = crypto.getRandomValues(new Uint8Array(n));
  return [...b].map((x) => ALPHA[x % ALPHA.length]).join("");
}

/** A short, readable, unique referral code derived from the name (e.g. JSMITH7K). */
export async function uniqueCode(name: string): Promise<string> {
  const stem = name.normalize("NFD").replace(/[^A-Za-z]/g, "").toUpperCase().slice(0, 6) || "ALA";
  for (let i = 0; i < 8; i++) {
    const code = stem + randomCode(i < 4 ? 2 : 4);
    if (!(await first("SELECT 1 FROM partners WHERE code = ?", code))) return code;
  }
  return "ALA" + randomCode(8);
}

export function slugify(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "partner";
}

export async function uniqueSlug(name: string, table: "partners" | "partner_pages" = "partners"): Promise<string> {
  const base = slugify(name);
  for (let i = 0; i < 20; i++) {
    const slug = i ? `${base}-${i + 1}` : base;
    if (!(await first(`SELECT 1 FROM ${table} WHERE slug = ?`, slug))) return slug;
  }
  return `${base}-${randomCode(4).toLowerCase()}`;
}

// ------------------------------------------------------------------ flags

export async function raiseFlag(partnerId: string | null, kind: string, severity: "info" | "warning" | "critical", detail: unknown) {
  // One open flag per partner and kind is enough: repeated signals update the detail.
  const open = await first<{ id: string }>("SELECT id FROM partner_flags WHERE status = 'open' AND kind = ? AND partner_id IS ?", kind, partnerId);
  if (open) {
    await run("UPDATE partner_flags SET detail_json = ?, severity = ? WHERE id = ?", JSON.stringify(detail), severity, open.id);
    return open.id;
  }
  const id = newId("flg_");
  await run("INSERT INTO partner_flags (id, partner_id, kind, severity, detail_json, status, created_at) VALUES (?, ?, ?, ?, ?, 'open', ?)", id, partnerId, kind, severity, JSON.stringify(detail), Date.now());
  return id;
}

// ------------------------------------------------------------------ affiliate applications

export interface AffiliateApplication {
  name: string; email: string; country: string; website: string; channel: string; audienceType: string; methods: string;
  acceptTerms: boolean; marketing?: boolean;
}

export function validateApplication(b: Record<string, unknown>): { ok: true; app: AffiliateApplication } | { ok: false; errors: Record<string, string> } {
  const app: AffiliateApplication = {
    name: clean(b.name, 80), email: clean(b.email, 160).toLowerCase(), country: clean(b.country, 60), website: clean(b.website, 200),
    channel: clean(b.channel, 200), audienceType: clean(b.audienceType ?? b.audience_type, 60), methods: clean(b.methods, 1000),
    acceptTerms: b.acceptTerms === true || b.acceptTerms === "on" || b.terms === "on", marketing: b.marketing === true || b.marketing === "on",
  };
  const errors: Record<string, string> = {};
  if (app.name.length < 2) errors.name = "Enter your full name.";
  if (!isValidEmail(app.email)) errors.email = "Enter a valid email address.";
  if (!app.country) errors.country = "Choose your country of residence.";
  if (!app.website && !app.channel) errors.website = "Give a website or your main promotional channel.";
  if (app.website && !/^https?:\/\//i.test(app.website)) app.website = "https://" + app.website;
  if (!app.audienceType) errors.audienceType = "Choose the type of audience you reach.";
  if (app.methods.length < 10) errors.methods = "Briefly describe how you intend to promote the Academy.";
  if (!app.acceptTerms) errors.acceptTerms = "You must accept the affiliate terms to apply.";
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, app };
}

/**
 * Create (or refresh) an affiliate application and email a verification link. The affiliate signs in
 * with the same account system as learners; an existing account simply gains an affiliate role.
 */
export async function applyAsAffiliate(app: AffiliateApplication, ctx: { ipHash: string; userId?: string | null }) {
  const s = await getSettings();
  const t = Date.now();
  const existingUser = await first<{ id: string; name: string }>("SELECT id, name FROM users WHERE email = ?", app.email);
  const existingAff = await first<PartnerRow>("SELECT * FROM partners WHERE kind = 'affiliate' AND contact_email = ?", app.email);
  if (existingAff && !["unverified", "rejected", "closed"].includes(existingAff.status)) {
    return { status: "exists" as const, partnerId: existingAff.id };
  }
  const recent = await first<{ n: number }>(
    "SELECT COUNT(*) AS n FROM audit_log WHERE action = 'affiliate.apply' AND created_at > ? AND json_extract(detail_json, '$.ip') = ?",
    t - 86_400_000, ctx.ipHash,
  ).catch(() => ({ n: 0 }));
  const risk = applicationRisk({
    email: app.email, website: app.website, channel: app.channel, methods: app.methods, country: app.country, name: app.name,
    existingEmail: !!(await first("SELECT 1 FROM partners WHERE contact_email = ? AND kind = 'organisation'", app.email)),
    recentFromSameIp: recent?.n ?? 0, isExistingLearner: !!existingUser,
  });
  let id = existingAff?.id;
  if (!id) {
    id = newId("aff_");
    await run(
      `INSERT INTO partners (id, kind, name, code, status, contact_email, country, website, channel, audience_type, methods, risk_score, risk_flags_json,
        terms_version, terms_accepted_at, marketing_consent_at, created_at, updated_at)
       VALUES (?, 'affiliate', ?, ?, 'unverified', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, app.name, await uniqueCode(app.name), app.email, app.country, app.website || null, app.channel || null, app.audienceType, app.methods,
      risk.score, JSON.stringify(risk.flags), s.affiliates.termsVersion, t, app.marketing ? t : null, t, t,
    );
  } else {
    await run(
      `UPDATE partners SET name = ?, status = 'unverified', country = ?, website = ?, channel = ?, audience_type = ?, methods = ?, risk_score = ?, risk_flags_json = ?,
        terms_version = ?, terms_accepted_at = ?, status_reason = NULL, updated_at = ? WHERE id = ?`,
      app.name, app.country, app.website || null, app.channel || null, app.audienceType, app.methods, risk.score, JSON.stringify(risk.flags), s.affiliates.termsVersion, t, t, id,
    );
  }
  await audit(ctx.userId ?? existingUser?.id ?? null, "affiliate.apply", id, { ip: ctx.ipHash, risk: risk.score });
  await track("affiliate_apply", { userId: ctx.userId ?? existingUser?.id ?? null, props: { risk: risk.score } });
  await sendVerification(id, app.email, app.name);
  return { status: "sent" as const, partnerId: id };
}

/** Verification link: proves control of the email, signs the person in and activates (or queues) the account. */
export async function sendVerification(partnerId: string, email: string, name: string) {
  const token = randomToken(32);
  await run("UPDATE partners SET verify_token_hash = ? WHERE id = ?", await sha256Hex(token), partnerId);
  // The link goes through the normal magic-link sign-in so the account exists and a session starts.
  const login = randomToken(32);
  const t = Date.now();
  const existing = await first<{ id: string }>("SELECT id FROM users WHERE email = ?", email);
  await run(
    "INSERT INTO login_tokens (token_hash, email, name, purpose, redirect, created_at, expires_at, meta_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    await sha256Hex(login), email, name, existing ? "login" : "register", `/affiliate/activate?p=${partnerId}&t=${token}`, t, t + 48 * 3_600_000,
    JSON.stringify({ name, years: 0, listed: false, marketing: false }),
  );
  await sendEmail("affiliate-verify", email, { name, url: appUrl(`/auth/verify?token=${encodeURIComponent(login)}`) }, existing?.id ?? null);
}

/** Called after the verification link signs the person in. Links the account and decides approval. */
export async function activateAffiliate(partnerId: string, token: string, user: { id: string; email: string; name: string }) {
  const p = await getPartner(partnerId);
  if (!p || p.kind !== "affiliate" || !p.verify_token_hash || p.verify_token_hash !== (await sha256Hex(token))) return { ok: false as const, error: "This verification link is not valid. Request a new one from the affiliate page." };
  if (p.contact_email !== user.email.toLowerCase()) return { ok: false as const, error: "Sign in with the email address you applied with." };
  const s = await getSettings();
  const t = Date.now();
  await batch([
    ["UPDATE partners SET email_verified_at = COALESCE(email_verified_at, ?), verify_token_hash = NULL, updated_at = ? WHERE id = ?", t, t, p.id],
    ["INSERT OR IGNORE INTO partner_members (partner_id, user_id, role, created_at) VALUES (?, ?, 'owner', ?)", p.id, user.id, t],
  ]);
  const low = p.risk_score < s.affiliates.reviewRiskScore;
  if (low && s.affiliates.autoApproveLowRisk) {
    await setStatus(p.id, "active", null, "Approved automatically: low-risk application with a verified email address.");
    return { ok: true as const, status: "active" as const };
  }
  await run("UPDATE partners SET status = 'pending', updated_at = ? WHERE id = ?", t, p.id);
  await raiseFlag(p.id, "application-review", p.risk_score >= 70 ? "critical" : "warning", { score: p.risk_score, flags: parseJson(p.risk_flags_json, []) });
  return { ok: true as const, status: "pending" as const };
}

/** Change a partner's status, with audit and the matching email. */
export async function setStatus(partnerId: string, status: PartnerStatus, actorId: string | null, reason?: string) {
  const p = await getPartner(partnerId);
  if (!p) throw new Error("Partner not found");
  const t = Date.now();
  await run(
    "UPDATE partners SET status = ?, status_reason = ?, approved_at = CASE WHEN ? = 'active' THEN COALESCE(approved_at, ?) ELSE approved_at END, approved_by = CASE WHEN ? = 'active' THEN ? ELSE approved_by END, updated_at = ? WHERE id = ?",
    status, reason ?? null, status, t, status, actorId, t, partnerId,
  );
  await audit(actorId, `partner.${status}`, partnerId, { from: p.status, reason });
  if (status === "active" && p.status !== "active") {
    const template = p.kind === "affiliate" ? "affiliate-approved" : "partner-activated";
    await sendEmail(template, p.contact_email, { name: p.name, code: p.code, url: appUrl(p.kind === "affiliate" ? "/affiliate" : `/partner/${p.id}`) }, null);
  }
  if (status === "suspended" && p.status !== "suspended") {
    await sendEmail("partner-suspended", p.contact_email, { name: p.name, reason: reason ?? "" }, null);
  }
}

/** Create an organisation partner (from an enquiry or directly) and invite its first administrator. */
export async function createOrganisation(o: { name: string; email: string; contactName: string; orgType?: string | null; website?: string | null; terms?: PartnerTerms; enquiryId?: string | null }, actorId: string) {
  const t = Date.now();
  const id = newId("org_");
  const slug = await uniqueSlug(o.name);
  await run(
    `INSERT INTO partners (id, kind, name, slug, code, status, contact_email, website, org_type, terms_json, email_verified_at, created_at, updated_at)
     VALUES (?, 'organisation', ?, ?, ?, 'pending', ?, ?, ?, ?, NULL, ?, ?)`,
    id, clean(o.name, 120), slug, await uniqueCode(o.name), o.email.toLowerCase(), o.website ?? null, o.orgType ?? null, JSON.stringify(o.terms ?? {}), t, t,
  );
  if (o.enquiryId) await run("UPDATE partner_enquiries SET status = 'converted', partner_id = ?, updated_at = ? WHERE id = ?", id, t, o.enquiryId);
  await audit(actorId, "partner.created", id, { enquiry: o.enquiryId ?? null });
  await invite(id, o.email, "owner", actorId, o.contactName);
  return id;
}

/** Invite a person to a partner account. The link signs them in (creating an account if needed) and adds the role. */
export async function invite(partnerId: string, email: string, role: PartnerRole, actorId: string | null, name?: string) {
  const p = await getPartner(partnerId);
  if (!p) throw new Error("Partner not found");
  if (!isValidEmail(email)) throw new Error("Invalid email");
  const token = randomToken(24);
  const t = Date.now();
  const id = newId("inv_");
  await run(
    "INSERT INTO partner_invites (id, partner_id, email, role, token_hash, expires_at, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    id, partnerId, email.toLowerCase(), role, await sha256Hex(token), t + 14 * 86_400_000, actorId, t,
  );
  const existing = await first<{ id: string; name: string }>("SELECT id, name FROM users WHERE email = ?", email.toLowerCase());
  const login = randomToken(32);
  await run(
    "INSERT INTO login_tokens (token_hash, email, name, purpose, redirect, created_at, expires_at, meta_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    await sha256Hex(login), email.toLowerCase(), name ?? existing?.name ?? null, existing ? "login" : "register", `/partner/join?i=${id}&t=${token}`, t, t + 14 * 86_400_000,
    JSON.stringify({ name: name ?? email.split("@")[0], years: 0, listed: false, marketing: false }),
  );
  await sendEmail("partner-invite", email, { name: name ?? existing?.name ?? "", org: p.name, role, url: appUrl(`/auth/verify?token=${encodeURIComponent(login)}`) }, existing?.id ?? null);
  await audit(actorId, "partner.invite", partnerId, { role });
  return id;
}

export async function acceptInvite(inviteId: string, token: string, user: { id: string; email: string }) {
  const inv = await first<{ id: string; partner_id: string; email: string; role: PartnerRole; token_hash: string; expires_at: number; accepted_at: number | null }>(
    "SELECT * FROM partner_invites WHERE id = ?", inviteId,
  );
  if (!inv || inv.token_hash !== (await sha256Hex(token)) || inv.accepted_at || inv.expires_at < Date.now()) return { ok: false as const, error: "This invitation is not valid or has expired." };
  if (inv.email !== user.email.toLowerCase()) return { ok: false as const, error: "Sign in with the email address the invitation was sent to." };
  const t = Date.now();
  await batch([
    ["INSERT INTO partner_members (partner_id, user_id, role, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(partner_id, user_id) DO UPDATE SET role = excluded.role", inv.partner_id, user.id, inv.role, t],
    ["UPDATE partner_invites SET accepted_at = ? WHERE id = ?", t, inv.id],
  ]);
  const p = (await getPartner(inv.partner_id))!;
  if (p.status === "pending" && inv.role === "owner") {
    await run("UPDATE partners SET email_verified_at = COALESCE(email_verified_at, ?) WHERE id = ?", t, p.id);
    await setStatus(p.id, "active", null, "Organisation administrator accepted the invitation.");
  }
  await audit(user.id, "partner.join", inv.partner_id, { role: inv.role });
  return { ok: true as const, partnerId: inv.partner_id };
}
