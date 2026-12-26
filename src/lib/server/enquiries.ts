import { all, first, run } from "./db";
import { newId } from "./crypto";
import { getSettings } from "./settings";
import { getPublicProfile } from "./directory";
import { sendEmail } from "./email";
import { audit, clean, isValidEmail, rateLimit } from "./security";
import { track } from "./analytics";

/**
 * Directory enquiries. The enquirer never sees the professional's email address and the
 * professional never sees the enquirer's; every message is relayed by the platform. A
 * professional may choose to share contact details of their own in a reply.
 */

export const REQUIREMENTS = [
  "Permanent role",
  "Fixed-term or temporary cover",
  "Freelance or project support",
  "General professional enquiry",
];

export type EnquiryStatus = "new" | "viewed" | "responded" | "declined" | "closed" | "spam";

export interface EnquiryRow {
  id: string;
  profile_user_id: string;
  name: string;
  organisation: string | null;
  email: string;
  phone: string | null;
  requirement: string;
  message: string;
  status: EnquiryStatus;
  ip_hash: string | null;
  created_at: number;
  viewed_at: number | null;
  responded_at: number | null;
  response_text: string | null;
  shared_contact: number;
}

const SPAM_WORDS = /\b(seo|backlinks?|casino|crypto(currency)?|bitcoin|forex|viagra|cialis|loan offer|guest post|web ?traffic|rank(ing)? your (site|website)|telegram|whatsapp me|escort|lottery|inheritance fund)\b/i;

/** Simple, explainable heuristics. Returns a reason when the message looks like spam. */
export function spamReason(e: { name: string; organisation?: string; message: string; email: string }): string | null {
  const links = (e.message.match(/https?:\/\/|www\./gi) ?? []).length;
  if (links > 2) return "links";
  if (/<a\s|\[url=|\[link=/i.test(e.message)) return "markup";
  if (SPAM_WORDS.test(e.message) || SPAM_WORDS.test(e.organisation ?? "")) return "keywords";
  const letters = e.message.replace(/[^A-Za-z]/g, "");
  if (letters.length > 40 && letters.replace(/[^A-Z]/g, "").length / letters.length > 0.7) return "shouting";
  if (/(.)\1{9,}/.test(e.message)) return "repetition";
  if (/https?:\/\//i.test(e.name)) return "name-link";
  const nonLatin = e.message.replace(/[\x00-ɏ -⁯₠-⃏]/g, "").length;
  if (nonLatin > e.message.length * 0.5 && e.message.length > 30) return "script";
  return null;
}

export interface EnquiryInput {
  slug: string;
  name: string;
  organisation: string;
  email: string;
  phone: string;
  requirement: string;
  message: string;
}

export function parseEnquiry(b: Record<string, unknown>): EnquiryInput {
  return {
    slug: clean(b.slug, 80),
    name: clean(b.name, 80),
    organisation: clean(b.organisation, 120),
    email: clean(b.email, 200).toLowerCase(),
    phone: clean(b.phone, 30).replace(/[^\d +()-]/g, ""),
    requirement: clean(b.requirement, 60),
    message: clean(b.message, 3000),
  };
}

export async function createEnquiry(input: EnquiryInput, ipHash: string, senderUserId: string | null = null): Promise<{ ok: true; spam: boolean } | { ok: false; error: string; status?: number }> {
  if (!input.name || input.name.length < 2) return { ok: false, error: "Please enter your name." };
  if (!isValidEmail(input.email)) return { ok: false, error: "Please enter a valid email address so the professional can reply." };
  if (!REQUIREMENTS.includes(input.requirement)) return { ok: false, error: "Please choose what your enquiry is about." };
  if (input.message.length < 20) return { ok: false, error: "Please write a short message (at least 20 characters)." };
  const prof = await getPublicProfile(input.slug);
  if (!prof || !prof.view.enquiry) return { ok: false, error: "This profile is not accepting enquiries.", status: 404 };
  // Members cannot enquire of themselves: replies would let them send any text to any address from the Academy.
  const ownerEmail = (await first<{ email: string }>("SELECT email FROM users WHERE id = ?", prof.row.user_id))?.email?.toLowerCase();
  if (senderUserId === prof.row.user_id || (ownerEmail && ownerEmail === input.email)) return { ok: false, error: "You cannot send an enquiry to your own profile." };

  const s = await getSettings();
  const since = Date.now() - 86_400_000;
  const today = (await first<{ n: number }>("SELECT COUNT(*) AS n FROM enquiries WHERE profile_user_id = ? AND created_at > ? AND status != 'spam'", prof.row.user_id, since))?.n ?? 0;
  if (today >= s.limits.enquiriesPerProfilePerDay) return { ok: false, error: "This professional has received the maximum number of enquiries for today. Please try again tomorrow.", status: 429 };
  if (!(await rateLimit(`enq-pair:${ipHash}:${prof.row.user_id}`, 2, 86_400))) return { ok: false, error: "You have already contacted this professional today.", status: 429 };

  const reason = spamReason(input);
  const id = newId("enq_");
  await run(
    "INSERT INTO enquiries (id, profile_user_id, name, organisation, email, phone, requirement, message, status, ip_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    id, prof.row.user_id, input.name, input.organisation || null, input.email, input.phone || null, input.requirement, input.message, reason ? "spam" : "new", ipHash, Date.now(),
  );
  if (reason) {
    await audit(null, "enquiry.spam_filtered", id, { reason });
    return { ok: true, spam: true }; // respond identically so filters cannot be probed
  }
  const owner = await first<{ email: string }>("SELECT email FROM users WHERE id = ?", prof.row.user_id);
  if (owner) await sendEmail("enquiry-received", owner.email, { from: input.name, org: input.organisation || undefined, requirement: input.requirement }, prof.row.user_id);
  await sendEmail("enquiry-confirmation", input.email, { to: prof.view.name });
  await track("enquiry", { userId: null, props: { tier: prof.row.tier } });
  return { ok: true, spam: false };
}

export async function listEnquiries(userId: string, filter: "open" | "all" | "spam" = "open") {
  const where = filter === "spam" ? "status = 'spam'" : filter === "all" ? "status != 'spam'" : "status IN ('new','viewed','responded')";
  return all<EnquiryRow>(`SELECT * FROM enquiries WHERE profile_user_id = ? AND ${where} ORDER BY created_at DESC LIMIT 200`, userId);
}

export async function getOwnEnquiry(userId: string, id: string) {
  return first<EnquiryRow>("SELECT * FROM enquiries WHERE id = ? AND profile_user_id = ?", id, userId);
}

export async function markViewed(userId: string, id: string) {
  await run("UPDATE enquiries SET status = 'viewed', viewed_at = ? WHERE id = ? AND profile_user_id = ? AND status = 'new'", Date.now(), id, userId);
}

export async function setEnquiryStatus(userId: string, id: string, status: "declined" | "spam" | "closed" | "viewed") {
  const r = await run("UPDATE enquiries SET status = ?, viewed_at = COALESCE(viewed_at, ?) WHERE id = ? AND profile_user_id = ?", status, Date.now(), id, userId);
  if (r.meta.changes) await audit(userId, `enquiry.${status}`, id);
  return !!r.meta.changes;
}

export async function replyToEnquiry(userId: string, id: string, message: string, contact: string, replierIpHash?: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const e = await getOwnEnquiry(userId, id);
  if (!e) return { ok: false, error: "Enquiry not found." };
  // An enquiry sent from the member's own connection is not answered by email (it could be used to mail any address).
  if (replierIpHash && e.ip_hash && e.ip_hash === replierIpHash) {
    await audit(userId, "enquiry.reply_blocked_same_origin", id);
    return { ok: false, error: "This enquiry was sent from the same connection you are using, so a reply cannot be emailed. Contact the Academy if this is a genuine enquiry." };
  }
  if (e.status === "spam" || e.status === "declined") return { ok: false, error: "Restore this enquiry before replying." };
  const text = clean(message, 4000);
  if (text.length < 2) return { ok: false, error: "Please write a reply." };
  if (!(await rateLimit(`enq-reply:${userId}`, 30, 86_400))) return { ok: false, error: "You have sent many replies today. Please try again tomorrow." };
  const prof = await first<{ display_name: string }>("SELECT display_name FROM profiles WHERE user_id = ?", userId);
  const shared = clean(contact, 200);
  await sendEmail("enquiry-reply", e.email, { from: prof?.display_name ?? "A directory member", message: text, contact: shared || undefined });
  await run(
    "UPDATE enquiries SET status = 'responded', responded_at = ?, response_text = ?, shared_contact = ?, viewed_at = COALESCE(viewed_at, ?) WHERE id = ?",
    Date.now(), text, shared ? 1 : 0, Date.now(), id,
  );
  await audit(userId, "enquiry.replied", id, { shared: !!shared });
  return { ok: true };
}

export async function unreadEnquiryCount(userId: string) {
  return (await first<{ n: number }>("SELECT COUNT(*) AS n FROM enquiries WHERE profile_user_id = ? AND status = 'new'", userId))?.n ?? 0;
}
