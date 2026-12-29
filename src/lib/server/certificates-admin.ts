/**
 * Administrator-recorded certification, for candidates assessed away from the platform. The
 * certificate, badge, verification page and directory listing are identical to those earned on the
 * platform: nothing public says how the assessment was taken. The evidence the administrator
 * records (assessment date, score against the pass mark, who marked it, a reference) is kept on the
 * certificate for administrators only, and every action is in the audit log.
 */
import { all, first, run } from "./db";
import { newId, randomToken, crockford } from "./crypto";
import { audit, isValidEmail } from "./security";
import { adminEmails } from "./env";
import { getSettings } from "./settings";
import { COURSE_ID } from "./status";
import { track } from "./analytics";
import { sendEmail } from "./email";
import { startFirstPeriod } from "./cpd";
import { AVAILABILITY, PRACTICE_AREAS, SOFTWARE, buildSearchText, ensureProfile, parseHourlyRate, refreshProfileTier, type EmploymentEntry } from "./directory";
import { initialiseVerification } from "./payments";

type Actor = { id: string };

export interface Evidence { assessedOn: string; scorePercent: number; markedBy: string; reference: string | null; notes: string | null }

const DAY = 86_400_000;
const CONTACT_RE = /https?:\/\/|www\.|[\w.+-]+@[\w-]+\.[a-z]|(?:\+44\s?|\b0)\d{2,4}[\s-]?\d{3,4}[\s-]?\d{3,4}/i;

export class CertInputError extends Error {}
const fail = (m: string): never => { throw new CertInputError(m); };

const text = (v: unknown, label: string, max: number, required = false): string => {
  const s = String(v ?? "").replace(/\s+/g, " ").trim();
  if (required && !s) fail(`${label} is required.`);
  if (s.length > max) fail(`${label} must be ${max} characters or fewer.`);
  return s;
};
const longText = (v: unknown, label: string, max: number): string => {
  const s = String(v ?? "").replace(/\r\n/g, "\n").trim();
  if (s.length > max) fail(`${label} must be ${max} characters or fewer.`);
  return s;
};
const list = (v: unknown, max = 20): string[] =>
  [...new Set(String(v ?? "").split(/[;,\n]/).map((x) => x.trim()).filter(Boolean))].slice(0, max).map((x) => x.slice(0, 80));
const pick = (v: unknown, allowed: readonly string[]): string[] =>
  (Array.isArray(v) ? v : v ? [v] : []).map(String).filter((x) => allowed.includes(x));

/** A London calendar date (YYYY-MM-DD) as midday UTC, so it never shifts a day either way. */
export function parseDay(v: unknown, label: string, { required = false, notFuture = true } = {}): number | null {
  const s = String(v ?? "").trim();
  if (!s) { if (required) fail(`${label} is required.`); return null; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) fail(`${label} must be a date.`);
  const t = Date.parse(`${s}T12:00:00Z`);
  if (!Number.isFinite(t) || t < Date.parse("2020-01-01T00:00:00Z")) fail(`${label} is not a valid date.`);
  if (notFuture && t > Date.now() + DAY) fail(`${label} cannot be in the future.`);
  return t;
}

/** Validate the evidence of an assessment taken away from the platform against the current pass mark. */
export async function readEvidence(b: Record<string, unknown>): Promise<Evidence> {
  const s = await getSettings();
  const assessedOn = String(b.assessed_on ?? "").trim();
  parseDay(assessedOn, "Date of the final examination", { required: true });
  const raw = String(b.score_percent ?? "").trim();
  const scorePercent = Number(raw);
  if (!raw || !Number.isFinite(scorePercent) || scorePercent < 0 || scorePercent > 100) fail("Enter the final examination score as a percentage from 0 to 100.");
  if (scorePercent < s.assessment.examPassPercent) fail(`The score is below the pass mark of ${s.assessment.examPassPercent}%. A certificate can only be recorded for a pass.`);
  return {
    assessedOn,
    scorePercent: Math.round(scorePercent * 10) / 10,
    markedBy: text(b.marked_by, "Marked by", 120, true),
    reference: text(b.reference, "Reference", 120) || null,
    notes: longText(b.notes, "Notes", 2000) || null,
  };
}

export interface ProfileInput {
  display_name: string; years: number; headline: string; location: string; availability: string; hourly_rate_pence: number | null;
  bio: string; experience_summary: string; employment: EmploymentEntry[]; practiceAreas: string[]; software: string[];
  skills: string[]; qualifications: string[]; languages: string[];
}

export function readProfile(b: Record<string, unknown>, fallbackName: string): ProfileInput {
  const roles = (Array.isArray(b.emp_role) ? b.emp_role : [b.emp_role]).map((x) => String(x ?? ""));
  const at = (k: string, i: number) => { const v = b[k]; return String((Array.isArray(v) ? v[i] : i === 0 ? v : "") ?? "").trim(); };
  const employment: EmploymentEntry[] = roles
    .map((_, i) => ({ role: at("emp_role", i).slice(0, 100), organisation: at("emp_org", i).slice(0, 120), from: at("emp_from", i).slice(0, 20), to: at("emp_to", i).slice(0, 20), summary: at("emp_summary", i).slice(0, 600) }))
    .filter((e) => e.role || e.organisation)
    .slice(0, 8);
  const rate = parseHourlyRate(b.hourly_rate);
  if (rate === "invalid") fail("Enter an hourly rate in pounds between 15 and 500, or leave it blank.");
  const availability = String(b.availability ?? "");
  const p: ProfileInput = {
    display_name: text(b.display_name, "Name shown on profile", 80) || fallbackName,
    years: Math.max(0, Math.min(60, Math.round(Number(b.years_experience) || 0))),
    headline: text(b.headline, "Headline", 120),
    location: text(b.location, "Location", 80),
    availability: AVAILABILITY.includes(availability) ? availability : "",
    hourly_rate_pence: rate as number | null,
    bio: longText(b.bio, "About", 1500),
    experience_summary: longText(b.experience_summary, "Experience summary", 1500),
    employment,
    practiceAreas: pick(b.practice_areas, PRACTICE_AREAS),
    software: pick(b.software, SOFTWARE),
    skills: list(b.skills),
    qualifications: list(b.qualifications, 10),
    languages: list(b.languages, 10),
  };
  if (p.display_name.length < 2) fail("Enter the name to show on the profile.");
  if (CONTACT_RE.test([p.headline, p.bio, p.experience_summary, ...employment.map((e) => e.summary)].join(" "))) {
    fail("Remove email addresses, phone numbers and web links from the profile. Enquiries reach members through the Academy.");
  }
  return p;
}

async function saveProfile(userId: string, p: ProfileInput, listed: boolean) {
  const t = Date.now();
  await run(
    `UPDATE profiles SET display_name = ?, years_experience = ?, headline = ?, location = ?, bio = ?, experience_summary = ?, employment_json = ?,
       practice_areas_json = ?, software_json = ?, skills_json = ?, qualifications_json = ?, languages_json = ?, availability = ?, hourly_rate_pence = ?,
       listed = ?, listing_consent_at = CASE WHEN ? = 1 THEN COALESCE(listing_consent_at, ?) ELSE NULL END, search_text = ?, updated_at = ? WHERE user_id = ?`,
    p.display_name, p.years, p.headline || null, p.location || null, p.bio || null, p.experience_summary || null, JSON.stringify(p.employment),
    JSON.stringify(p.practiceAreas), JSON.stringify(p.software), JSON.stringify(p.skills), JSON.stringify(p.qualifications), JSON.stringify(p.languages),
    p.availability || null, p.hourly_rate_pence, listed ? 1 : 0, listed ? 1 : 0, t,
    buildSearchText({ display_name: p.display_name, headline: p.headline, location: p.location, bio: p.bio, skills: p.skills, practiceAreas: p.practiceAreas, software: p.software }),
    t, userId,
  );
}

/** Find the account for an address, or create one (not signed in, address unconfirmed until they use a sign-in link). */
async function accountFor(email: string, name: string, actor: Actor): Promise<{ id: string; created: boolean }> {
  const u = await first<{ id: string; role: string }>("SELECT id, role FROM users WHERE email = ?", email);
  if (u) {
    if (u.id === actor.id) fail("You cannot record a certificate for your own account.");
    return { id: u.id, created: false };
  }
  if (adminEmails().includes(email)) fail("Administrator addresses cannot be given member accounts here.");
  const id = newId("u_");
  const t = Date.now();
  await run(
    "INSERT INTO users (id, email, name, role, created_at, email_verified_at, marketing_opt_in, marketing_consent_at, unsubscribe_token, pseudonym, created_via) VALUES (?, ?, ?, 'user', ?, NULL, 0, NULL, ?, ?, 'admin')",
    id, email, name, t, randomToken(18), `Learner ${id.slice(-4).toUpperCase()}`,
  );
  await ensureProfile(id, name, 0, false);
  await audit(actor.id, "admin.member_create", id, { email });
  return { id, created: true };
}

/** Give a member a membership paid away from the platform, ending on a date (nothing renews). */
export async function setOfflineMembership(actor: Actor, userId: string, until: number | null, req?: Request) {
  const t = Date.now();
  if (until === null) {
    await run("UPDATE subscriptions SET status = 'canceled', canceled_at = ?, current_period_end = ?, updated_at = ? WHERE provider_sub_id = ?", t, t, t, `offline_${userId}`);
  } else {
    if (until <= t) fail("The membership end date must be in the future.");
    await run(
      `INSERT INTO subscriptions (id, user_id, provider_sub_id, plan, status, current_period_end, cancel_at_period_end, amount_pence, created_at, updated_at)
       VALUES (?, ?, ?, 'offline', 'active', ?, 1, 0, ?, ?)
       ON CONFLICT(provider_sub_id) DO UPDATE SET status = 'active', current_period_end = excluded.current_period_end, canceled_at = NULL, updated_at = excluded.updated_at`,
      newId("sub_"), userId, `offline_${userId}`, until, t, t,
    );
  }
  await initialiseVerification(userId);
  await refreshProfileTier(userId);
  await audit(actor.id, "admin.membership_offline", userId, { until }, req);
}

export interface IssueResult { userId: string; credential: string; createdAccount: boolean }

/**
 * Record a certificate for someone assessed away from the platform, optionally with their directory
 * profile and a membership paid away from the platform. The administrator confirms the candidate
 * passed the same assessments the verification page describes, and the listing consent.
 */
export async function issueRecordedCertificate(actor: Actor, b: Record<string, unknown>, req?: Request): Promise<IssueResult> {
  if (b.confirm_passed !== "1") fail("Confirm that the candidate passed the module assessments, the certification simulations and the final examination.");
  const email = String(b.email ?? "").trim().toLowerCase();
  if (!isValidEmail(email)) fail("Enter the candidate's email address. Sign-in links and directory enquiries are sent to it.");
  const holder = text(b.holder_name, "Name on the certificate", 80, true);
  if (holder.length < 2) fail("Enter the full name for the certificate.");
  const evidence = await readEvidence(b);
  const issuedAt = parseDay(b.issued_on, "Certificate date") ?? Date.now();
  if (issuedAt < Date.parse(`${evidence.assessedOn}T00:00:00Z`)) fail("The certificate date cannot be before the date of the final examination.");
  const withProfile = b.with_profile === "1";
  const listed = withProfile && b.listed === "1";
  if (listed && b.confirm_listing !== "1") fail("Confirm that the candidate agreed to be listed in the public directory.");
  const profile = withProfile ? readProfile(b, holder) : null;
  const membershipUntil = parseDay(b.membership_until, "Membership paid until", { notFuture: false });

  const acct = await accountFor(email, holder, actor);
  const existing = await first<{ credential_id: string; status: string }>("SELECT credential_id, status FROM certificates WHERE user_id = ? AND course_id = ?", acct.id, COURSE_ID);
  if (existing) fail(`This person already has certificate ${existing.credential_id} (${existing.status}). Open it to amend or reinstate it.`);

  const credential = `ALA-${new Date(issuedAt).getUTCFullYear()}-${crockford(4)}-${crockford(4)}`;
  await run(
    "INSERT INTO certificates (credential_id, user_id, course_id, holder_name, issued_at, status, exam_assessment_id, exam_score, issued_by, evidence_json) VALUES (?, ?, ?, ?, ?, 'valid', NULL, ?, ?, ?)",
    credential, acct.id, COURSE_ID, holder, issuedAt, evidence.scorePercent / 100, actor.id, JSON.stringify(evidence),
  );
  await run("UPDATE users SET name = CASE WHEN ? = 1 THEN ? ELSE name END WHERE id = ?", acct.created ? 1 : 0, holder, acct.id);
  await startFirstPeriod(acct.id, issuedAt);
  if (profile) {
    await saveProfile(acct.id, profile, listed);
    if (listed) await audit(actor.id, "admin.profile_listed_with_consent", acct.id, { consent: text(b.consent_note, "Consent note", 300) || null }, req);
  }
  if (membershipUntil) await setOfflineMembership(actor, acct.id, membershipUntil, req);
  await refreshProfileTier(acct.id);
  await audit(actor.id, "admin.certificate_record", credential, { userId: acct.id, createdAccount: acct.created, evidence }, req);
  await track("certified", { userId: acct.id });
  if (b.send_email === "1") await sendEmail("certification", email, { name: holder, credential }, acct.id);
  return { userId: acct.id, credential, createdAccount: acct.created };
}

/** Correct a certificate: the holder's name and date on any certificate; the evidence on one an administrator recorded. */
export async function amendCertificate(actor: Actor, credentialId: string, b: Record<string, unknown>, req?: Request) {
  const c = await first<{ user_id: string; holder_name: string; issued_at: number; issued_by: string | null; evidence_json: string | null; exam_score: number | null }>(
    "SELECT user_id, holder_name, issued_at, issued_by, evidence_json, exam_score FROM certificates WHERE credential_id = ?", credentialId);
  if (!c) fail("Certificate not found.");
  const cert = c!;
  const reason = text(b.reason, "Reason for the change", 300, true);
  const holder = text(b.holder_name, "Name on the certificate", 80, true);
  const issuedAt = parseDay(b.issued_on, "Certificate date") ?? cert.issued_at;
  let evidence: Evidence | null = cert.evidence_json ? JSON.parse(cert.evidence_json) : null;
  let score = cert.exam_score;
  if (cert.issued_by) {
    evidence = await readEvidence(b);
    if (issuedAt < Date.parse(`${evidence.assessedOn}T00:00:00Z`)) fail("The certificate date cannot be before the date of the final examination.");
    score = evidence.scorePercent / 100;
  }
  const before = { holder: cert.holder_name, issuedAt: cert.issued_at, evidence: cert.evidence_json ? JSON.parse(cert.evidence_json) : null };
  await run("UPDATE certificates SET holder_name = ?, issued_at = ?, evidence_json = ?, exam_score = ?, amended_at = ? WHERE credential_id = ?",
    holder, issuedAt, evidence ? JSON.stringify(evidence) : null, score, Date.now(), credentialId);
  // The cached PDF shows the old name or date: drop it so the next download is regenerated.
  try { const { getEnv } = await import("./env"); await getEnv().FILES?.delete(`certificates/${credentialId}-v1.pdf`); } catch { /* best effort */ }
  await refreshProfileTier(cert.user_id);
  await audit(actor.id, "admin.certificate_amend", credentialId, { userId: cert.user_id, reason, before, after: { holder, issuedAt, evidence } }, req);
}

export async function certificateDetail(credentialId: string) {
  const c = await first<Record<string, any>>(
    `SELECT c.*, u.email, u.name AS user_name, u.created_via, u.last_login_at, p.slug, p.listed, p.tier,
       (SELECT current_period_end FROM subscriptions s WHERE s.provider_sub_id = 'offline_' || c.user_id AND s.status = 'active') AS offline_until,
       (SELECT email FROM users a WHERE a.id = c.issued_by) AS issued_by_email
     FROM certificates c LEFT JOIN users u ON u.id = c.user_id LEFT JOIN profiles p ON p.user_id = c.user_id WHERE c.credential_id = ?`, credentialId);
  if (!c) return null;
  const history = await all<{ action: string; created_at: number; detail_json: string | null; actor_email: string | null }>(
    `SELECT a.action, a.created_at, a.detail_json, u.email AS actor_email FROM audit_log a LEFT JOIN users u ON u.id = a.actor_user_id
     WHERE a.target = ? ORDER BY a.created_at DESC LIMIT 30`, credentialId).catch(() => []);
  return { ...c, evidence: c.evidence_json ? (JSON.parse(c.evidence_json) as Evidence) : null, history };
}
