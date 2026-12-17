import type { AstroCookies } from "astro";
import { batch, first, run } from "./db";
import { adminEmails, appUrl, isProduction } from "./env";
import { newId, randomToken, sha256Hex } from "./crypto";
import { sendEmail } from "./email";
import { audit, clean } from "./security";
import { ensureProfile } from "./directory";
import { track } from "./analytics";

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: "user" | "admin";
  status: string;
  created_at: number;
  reminders_opt_in: number;
  marketing_opt_in: number;
  leaderboard_opt_in: number;
  pseudonym: string | null;
  weekly_goal_days: number;
  streak_freezes: number;
  exam_time_multiplier: number;
  distraction_free: number;
  resume_url: string | null;
  stripe_customer_id: string | null;
}

export const SESSION_COOKIE = "ala_session";
const SESSION_DAYS = 30;
const LINK_MINUTES = 20;

export async function getSessionUser(cookies: AstroCookies): Promise<SessionUser | null> {
  const token = cookies.get(SESSION_COOKIE)?.value;
  if (!token || token.length < 20 || token.length > 100) return null;
  const idHash = await sha256Hex(token);
  const row = await first<SessionUser & { expires_at: number; last_seen_at: number }>(
    `SELECT u.*, s.expires_at, s.last_seen_at FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.id_hash = ? AND s.expires_at > ? AND u.status = 'active'`,
    idHash, Date.now(),
  );
  if (!row) return null;
  // Rolling expiry, written at most hourly to limit database writes.
  if (Date.now() - row.last_seen_at > 3_600_000) {
    await run("UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE id_hash = ?", Date.now(), Date.now() + SESSION_DAYS * 86_400_000, idHash);
  }
  return row;
}

export async function createSession(cookies: AstroCookies, userId: string, userAgent: string | null) {
  const token = randomToken(32);
  const t = Date.now();
  await run(
    "INSERT INTO sessions (id_hash, user_id, created_at, expires_at, last_seen_at, user_agent) VALUES (?, ?, ?, ?, ?, ?)",
    await sha256Hex(token), userId, t, t + SESSION_DAYS * 86_400_000, t, (userAgent ?? "").slice(0, 200),
  );
  await run("UPDATE users SET last_login_at = ? WHERE id = ?", t, userId);
  cookies.set(SESSION_COOKIE, token, {
    path: "/",
    httpOnly: true,
    secure: isProduction(),
    sameSite: "lax",
    maxAge: SESSION_DAYS * 86_400,
  });
}

export async function destroySession(cookies: AstroCookies) {
  const token = cookies.get(SESSION_COOKIE)?.value;
  if (token) await run("DELETE FROM sessions WHERE id_hash = ?", await sha256Hex(token));
  cookies.delete(SESSION_COOKIE, { path: "/" });
}

export interface RegistrationMeta {
  name: string;
  years: number;
  listed: boolean;
  marketing: boolean;
  /** Referral code and campaign carried in the URL (partner pages, referral links) — attribution without cookies. */
  ref?: string;
  refCampaign?: string;
}

/**
 * Issue a single-use magic link. For registration, the account is only created when the
 * link is opened (which verifies control of the email address). For sign-in to an unknown
 * address no email is sent, and the response is identical to avoid account enumeration.
 */
export async function issueMagicLink(opts: { email: string; purpose: "login" | "register"; redirect?: string; meta?: RegistrationMeta }) {
  const email = opts.email.trim().toLowerCase();
  const existing = await first<{ id: string; name: string; status: string }>("SELECT id, name, status FROM users WHERE email = ?", email);
  let purpose = opts.purpose;
  if (purpose === "login" && !existing) return { sent: false };
  if (existing?.status === "suspended" || existing?.status === "deleted") return { sent: false };
  if (purpose === "register" && existing) purpose = "login"; // already registered: just sign in
  const token = randomToken(32);
  const t = Date.now();
  await run(
    "INSERT INTO login_tokens (token_hash, email, name, purpose, redirect, created_at, expires_at, meta_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    await sha256Hex(token), email, opts.meta?.name ?? existing?.name ?? null, purpose, opts.redirect ?? null, t, t + LINK_MINUTES * 60_000,
    opts.meta ? JSON.stringify(opts.meta) : null,
  );
  const url = appUrl(`/auth/verify?token=${encodeURIComponent(token)}`);
  await sendEmail("magic-link", email, { name: existing?.name ?? opts.meta?.name, url, purpose }, existing?.id);
  return { sent: true };
}

export async function consumeMagicLink(token: string): Promise<{ userId: string; redirect: string | null; created: boolean } | { error: string }> {
  if (!token || token.length > 100) return { error: "invalid" };
  const hash = await sha256Hex(token);
  // Mark used atomically: only one request can claim the token.
  const claimed = await first<{ email: string; name: string | null; purpose: string; redirect: string | null; expires_at: number; meta_json: string | null }>(
    "UPDATE login_tokens SET used_at = ? WHERE token_hash = ? AND used_at IS NULL RETURNING email, name, purpose, redirect, expires_at, meta_json",
    Date.now(), hash,
  );
  if (!claimed) return { error: "used" };
  if (claimed.expires_at < Date.now()) return { error: "expired" };
  const user = await first<{ id: string; status: string }>("SELECT id, status FROM users WHERE email = ?", claimed.email);
  if (user) {
    if (user.status !== "active") return { error: "inactive" };
    await run("UPDATE users SET email_verified_at = COALESCE(email_verified_at, ?) WHERE id = ?", Date.now(), user.id);
    return { userId: user.id, redirect: claimed.redirect, created: false };
  }
  if (claimed.purpose !== "register") return { error: "invalid" };
  const meta = JSON.parse(claimed.meta_json ?? "{}") as Partial<RegistrationMeta>;
  const id = newId("u_");
  const name = clean(meta.name || claimed.name || claimed.email.split("@")[0], 80);
  const role = adminEmails().includes(claimed.email) ? "admin" : "user";
  const t = Date.now();
  await batch([
    [
      "INSERT INTO users (id, email, name, role, created_at, email_verified_at, marketing_opt_in, marketing_consent_at, unsubscribe_token, pseudonym) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      id, claimed.email, name, role, t, t, meta.marketing ? 1 : 0, meta.marketing ? t : null, randomToken(18), `Learner ${id.slice(-4).toUpperCase()}`,
    ],
  ]);
  await ensureProfile(id, name, Math.max(0, Math.min(60, Number(meta.years) || 0)), !!meta.listed);
  await audit(id, "user.register", id);
  if (meta.ref && /^[A-Za-z0-9]{3,24}$/.test(meta.ref)) {
    try { await (await import("./referrals")).attachReferralToUser(meta.ref, meta.refCampaign ?? null, id, "link"); } catch { /* never block registration */ }
  }
  await track("register", { userId: id });
  await sendEmail("welcome", claimed.email, { name }, id);
  return { userId: id, redirect: claimed.redirect, created: true };
}

/** Promote configured administrator emails on sign-in (bootstrap without manual SQL). */
export async function syncAdminRole(userId: string, email: string) {
  if (adminEmails().includes(email.toLowerCase())) await run("UPDATE users SET role = 'admin' WHERE id = ? AND role != 'admin'", userId);
}
