import type { AstroCookies } from "astro";
import { batch, first, run } from "./db";
import { adminEmails, appUrl, isPreview, isProduction } from "./env";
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
const LINK_MINUTES = 20;
const HOUR = 3_600_000;
const DAY = 86_400_000;

/**
 * Session lifetimes. Members: 30 days idle (rolling) and 90 days absolute, then a fresh sign-in.
 * Administrators: 2 hours idle and 12 hours absolute, so privileged access is re-authenticated
 * at least daily and an unattended admin browser does not stay signed in.
 */
export const SESSION_POLICY = {
  user: { idleMs: 30 * DAY, absoluteMs: 90 * DAY, touchEveryMs: HOUR },
  admin: { idleMs: 2 * HOUR, absoluteMs: 12 * HOUR, touchEveryMs: 5 * 60_000 },
} as const;
const SESSION_DAYS = 30; // cookie lifetime; the server-side policy above is authoritative

export interface SessionTimes { created_at: number; expires_at: number; last_seen_at: number }

/** Pure policy check: is this session still valid for this role at `now`, and should last-seen be refreshed? */
export function sessionState(s: SessionTimes, role: string, now: number): { valid: boolean; touch: boolean } {
  const p = role === "admin" ? SESSION_POLICY.admin : SESSION_POLICY.user;
  const valid = s.expires_at > now && now - s.created_at < p.absoluteMs && now - s.last_seen_at < p.idleMs;
  return { valid, touch: valid && now - s.last_seen_at > p.touchEveryMs };
}

export async function getSessionUser(cookies: AstroCookies): Promise<SessionUser | null> {
  const token = cookies.get(SESSION_COOKIE)?.value;
  if (!token || token.length < 20 || token.length > 100) return null;
  const idHash = await sha256Hex(token);
  const now = Date.now();
  const row = await first<SessionUser & { s_created_at: number; expires_at: number; last_seen_at: number }>(
    `SELECT u.*, s.created_at AS s_created_at, s.expires_at, s.last_seen_at FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.id_hash = ? AND s.expires_at > ? AND u.status = 'active'`,
    idHash, now,
  );
  if (!row) return null;
  const st = sessionState({ created_at: row.s_created_at, expires_at: row.expires_at, last_seen_at: row.last_seen_at }, row.role, now);
  if (!st.valid) {
    await run("DELETE FROM sessions WHERE id_hash = ?", idHash);
    return null;
  }
  // Rolling idle expiry, written at most every touchEveryMs to limit database writes.
  if (st.touch) {
    await run("UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE id_hash = ?", now, now + SESSION_DAYS * DAY, idHash);
  }
  const { s_created_at: _c, expires_at: _e, last_seen_at: _l, ...user } = row;
  return user as SessionUser;
}

/** Session cookie flags: HttpOnly, SameSite=Lax, Secure on every deployed (HTTPS) environment. */
export function sessionCookieOptions(maxAgeSeconds: number) {
  return { path: "/", httpOnly: true, secure: isProduction() || isPreview(), sameSite: "lax" as const, maxAge: maxAgeSeconds };
}

export async function createSession(cookies: AstroCookies, userId: string, userAgent: string | null) {
  // Rotate: any session already held by this browser is revoked server-side before a new one is issued.
  const previous = cookies.get(SESSION_COOKIE)?.value;
  if (previous && previous.length <= 100) await run("DELETE FROM sessions WHERE id_hash = ?", await sha256Hex(previous));
  const token = randomToken(32);
  const t = Date.now();
  await run(
    "INSERT INTO sessions (id_hash, user_id, created_at, expires_at, last_seen_at, user_agent) VALUES (?, ?, ?, ?, ?, ?)",
    await sha256Hex(token), userId, t, t + SESSION_DAYS * DAY, t, (userAgent ?? "").slice(0, 200),
  );
  await run("UPDATE users SET last_login_at = ? WHERE id = ?", t, userId);
  cookies.set(SESSION_COOKIE, token, sessionCookieOptions(SESSION_DAYS * 86_400));
}

export async function destroySession(cookies: AstroCookies) {
  const token = cookies.get(SESSION_COOKIE)?.value;
  if (token && token.length <= 100) await run("DELETE FROM sessions WHERE id_hash = ?", await sha256Hex(token));
  cookies.delete(SESSION_COOKIE, { path: "/" });
}

/** "Sign out of all devices": revoke every session for the account server-side. Returns how many were removed. */
export async function revokeAllSessions(userId: string): Promise<number> {
  const r = await run("DELETE FROM sessions WHERE user_id = ?", userId);
  return r.meta.changes ?? 0;
}

export interface RegistrationMeta {
  name: string;
  years: number;
  listed: boolean;
  marketing: boolean;
  /** Referral code and campaign carried in the URL (partner pages, referral links) — attribution without cookies. */
  ref?: string;
  refCampaign?: string;
  /** Campaign context (?cx=slug~variant) from a campaign landing page. */
  cx?: string;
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
  await sendEmail("magic-link", email, { name: existing?.name ?? opts.meta?.name, url, purpose, listed: opts.meta ? (opts.meta.listed ? "yes" : "no") : undefined }, existing?.id);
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
  const user = await first<{ id: string; status: string; email_verified_at: number | null; created_via: string | null }>("SELECT id, status, email_verified_at, created_via FROM users WHERE email = ?", claimed.email);
  if (user) {
    if (user.status !== "active") return { error: "inactive" };
    // An account created at checkout is confirmed by its first emailed link. Sessions issued
    // before that (on the checkout success page) end, so only the owner of the address keeps access.
    if (!user.email_verified_at && user.created_via === "checkout") await revokeAllSessions(user.id);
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
  if (meta.cx) {
    try { const c = await import("./campaigns"); await c.joinCampaign(id, await c.resolveContext(meta.cx), "register", true); } catch { /* never block registration */ }
  }
  await track("register", { userId: id });
  await sendEmail("welcome", claimed.email, { name, listed: meta.listed ? "yes" : "no" }, id);
  return { userId: id, redirect: claimed.redirect, created: true };
}

/**
 * Guest checkout: create an account before payment, without signing anyone in. The address is not
 * yet confirmed (email_verified_at stays empty) and the profile is not listed in the directory.
 * Never used for administrator addresses, which must sign in through an emailed link.
 */
export async function createCheckoutAccount(o: { email: string; name: string; marketing: boolean }): Promise<string> {
  if (adminEmails().includes(o.email)) throw new Error("admin address");
  const id = newId("u_");
  const name = clean(o.name || o.email.split("@")[0], 80);
  const t = Date.now();
  await run(
    "INSERT INTO users (id, email, name, role, created_at, email_verified_at, marketing_opt_in, marketing_consent_at, unsubscribe_token, pseudonym, created_via) VALUES (?, ?, ?, 'user', ?, NULL, ?, ?, ?, ?, 'checkout')",
    id, o.email, name, t, o.marketing ? 1 : 0, o.marketing ? t : null, randomToken(18), `Learner ${id.slice(-4).toUpperCase()}`,
  );
  await ensureProfile(id, name, 0, false);
  await audit(id, "user.register", id, { via: "checkout" });
  await track("register", { userId: id, props: { via: "checkout" } });
  return id;
}

/**
 * Whether guest checkout may use the account that already holds this address: only an account that
 * guest checkout itself created, that nobody has signed in to and that has no active enrolment
 * (a buyer who left an earlier checkout unpaid). Any other account must sign in first.
 */
export async function reusableCheckoutAccount(email: string): Promise<{ id: string; name: string; email: string; stripe_customer_id: string | null } | "sign-in" | null> {
  const u = await first<{ id: string; name: string; email: string; stripe_customer_id: string | null; created_via: string | null; last_login_at: number | null; email_verified_at: number | null; status: string }>(
    "SELECT id, name, email, stripe_customer_id, created_via, last_login_at, email_verified_at, status FROM users WHERE email = ?", email);
  if (!u) return null;
  if (u.status !== "active" || u.created_via !== "checkout" || u.last_login_at || u.email_verified_at) return "sign-in";
  const enrolled = await first("SELECT 1 AS x FROM enrolments WHERE user_id = ? AND status = 'active'", u.id);
  return enrolled ? "sign-in" : { id: u.id, name: u.name, email: u.email, stripe_customer_id: u.stripe_customer_id };
}

/** Promote configured administrator emails on sign-in (bootstrap without manual SQL). */
export async function syncAdminRole(userId: string, email: string) {
  if (adminEmails().includes(email.toLowerCase())) await run("UPDATE users SET role = 'admin' WHERE id = ? AND role != 'admin'", userId);
}
