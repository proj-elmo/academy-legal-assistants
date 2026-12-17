/**
 * Group enrolments: an organisation's licence pool, filled by named invitations or by access codes.
 *
 * Capacity
 * - A pool has `seats` places. A place is used by an invitation (pending or claimed), by a claimed seat
 *   that was later revoked (the enrolment it granted is not taken back, so the place is not returned),
 *   and by the unused remainder of every live access code (codes reserve capacity when created).
 * - Revoking an unclaimed invitation frees its place. Revoking a claimed seat only ends the
 *   organisation's reporting for that learner: the learner keeps the enrolment already granted.
 *
 * Privacy
 * - Organisations see aggregate progress for their pool. Individual rows are returned only for learners
 *   who ticked the (unticked by default) consent box when claiming, and only while the pool's agreement
 *   allows individual reporting (`share_progress`).
 * - An organisation never sees a learner's account email: only the address the organisation itself
 *   entered for an invitation. Code redemptions carry no email at all.
 *
 * Group enrolment is optional and independent of any employment or recruitment service.
 */
import { all, first, run } from "./db";
import { appUrl } from "./env";
import { newId, randomToken, sha256Hex } from "./crypto";
import { sendEmail } from "./email";
import { audit, isValidEmail } from "./security";
import { fmtDate } from "./time";
import { COURSE_ID } from "./status";
import { MODULES } from "../content";
import { PRODUCT_NAMES, fulfilEnrolment, type Product } from "./payments";

export const SEAT_INVITE_DAYS = 14;
const DAY = 86_400_000;
const MAX_EMAILS_PER_REQUEST = 200;

export interface PoolRow {
  id: string; partner_id: string; product: Product; seats: number; price_pence: number; complimentary: number; status: "active" | "suspended" | "expired";
  expires_at: number | null; share_progress: number; agreement_ref: string | null; created_by: string | null; created_at: number;
}
export interface SeatRow {
  id: string; pool_id: string; email: string | null; user_id: string | null; status: "invited" | "claimed" | "revoked"; token_hash: string | null;
  share_consent_at: number | null; invited_at: number; claimed_at: number | null;
}
export interface CodeRow { code: string; pool_id: string; max_uses: number; uses: number; expires_at: number | null; active: number; created_at: number }

type Fail = { ok: false; error: string };

// ------------------------------------------------------------------ lookups and capacity

export const getPool = (id: string) => first<PoolRow>("SELECT * FROM licence_pools WHERE id = ?", id);
export const poolsFor = (partnerId: string) => all<PoolRow>("SELECT * FROM licence_pools WHERE partner_id = ? ORDER BY created_at DESC", partnerId);

export function poolUsable(p: PoolRow, now = Date.now()): string | null {
  if (p.status !== "active") return "This group licence is not active.";
  if (p.expires_at && p.expires_at < now) return "This group licence has expired.";
  return null;
}

export interface PoolUsage { seats: number; invited: number; claimed: number; revokedAfterClaim: number; reservedByCodes: number; available: number }

/** How the pool's places are used. `available` is what new invitations or codes may take. */
export async function poolUsage(pool: PoolRow, now = Date.now()): Promise<PoolUsage> {
  const [s, c] = await Promise.all([
    first<{ invited: number; claimed: number; revoked: number }>(
      `SELECT COALESCE(SUM(CASE WHEN status = 'invited' THEN 1 ELSE 0 END), 0) AS invited,
              COALESCE(SUM(CASE WHEN status = 'claimed' THEN 1 ELSE 0 END), 0) AS claimed,
              COALESCE(SUM(CASE WHEN status = 'revoked' AND claimed_at IS NOT NULL THEN 1 ELSE 0 END), 0) AS revoked
       FROM licence_seats WHERE pool_id = ?`, pool.id,
    ),
    first<{ r: number }>(
      "SELECT COALESCE(SUM(max_uses - uses), 0) AS r FROM access_codes WHERE pool_id = ? AND active = 1 AND uses < max_uses AND (expires_at IS NULL OR expires_at > ?)", pool.id, now,
    ),
  ]);
  const invited = s?.invited ?? 0, claimed = s?.claimed ?? 0, revokedAfterClaim = s?.revoked ?? 0, reservedByCodes = c?.r ?? 0;
  return { seats: pool.seats, invited, claimed, revokedAfterClaim, reservedByCodes, available: Math.max(0, pool.seats - invited - claimed - revokedAfterClaim - reservedByCodes) };
}

/** Seats for the organisation's seat-management table: only the invitation email the organisation entered. */
export async function poolSeats(poolId: string) {
  return all<{ id: string; email: string | null; status: SeatRow["status"]; invited_at: number; claimed_at: number | null; via_code: number }>(
    `SELECT id, email, status, invited_at, claimed_at, CASE WHEN email IS NULL THEN 1 ELSE 0 END AS via_code
     FROM licence_seats WHERE pool_id = ? ORDER BY invited_at DESC LIMIT 1000`, poolId,
  );
}

export const poolCodes = (poolId: string) => all<CodeRow>("SELECT * FROM access_codes WHERE pool_id = ? ORDER BY created_at DESC", poolId);

/** Pools for an organisation with their usage, for dashboards. */
export async function poolsWithUsage(partnerId: string) {
  const pools = await poolsFor(partnerId);
  return Promise.all(pools.map(async (p) => ({ ...p, usage: await poolUsage(p) })));
}

// ------------------------------------------------------------------ administration

/** Create a licence pool. Callers must be site administrators (or a test aid outside production). */
export async function createPool(o: {
  partnerId: string; product: Product; seats: number; pricePence?: number; complimentary?: boolean; expiresAt?: number | null;
  shareProgress?: boolean; agreementRef?: string | null;
}, actorId: string | null) {
  const partner = await first<{ kind: string }>("SELECT kind FROM partners WHERE id = ?", o.partnerId);
  if (!partner || partner.kind !== "organisation") throw new Error("Licence pools belong to organisation accounts");
  if (o.product !== "certification" && o.product !== "complete") throw new Error("Unknown product");
  const seats = Math.floor(o.seats);
  if (!(seats >= 1 && seats <= 10_000)) throw new Error("Seats must be between 1 and 10,000");
  const id = newId("lpl_");
  await run(
    `INSERT INTO licence_pools (id, partner_id, product, seats, price_pence, complimentary, status, expires_at, share_progress, agreement_ref, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)`,
    id, o.partnerId, o.product, seats, Math.max(0, Math.round(o.pricePence ?? 0)), o.complimentary ? 1 : 0, o.expiresAt ?? null, o.shareProgress ? 1 : 0,
    o.agreementRef ?? null, actorId, Date.now(),
  );
  await audit(actorId, "licence_pool.create", id, { partner: o.partnerId, seats, product: o.product });
  return id;
}

// ------------------------------------------------------------------ invitations

/** Split pasted text or CSV into candidate email addresses (any column, any separator). */
export function parseEmails(text: string): string[] {
  const found = String(text ?? "").toLowerCase().match(/[a-z0-9._%+'-]+@[a-z0-9.-]+\.[a-z]{2,}/g) ?? [];
  return [...new Set(found)];
}

/**
 * Invite people to claim a seat. Each address gets a personal claim link that signs them in (creating
 * an account if needed). An address already invited and not yet claimed is re-sent a fresh link.
 */
export async function inviteSeats(poolId: string, emails: string[], actorId: string | null) {
  const pool = await getPool(poolId);
  if (!pool) return { ok: false as const, error: "Group licence not found." };
  const unusable = poolUsable(pool);
  if (unusable) return { ok: false as const, error: unusable };
  const org = await first<{ name: string; status: string }>("SELECT name, status FROM partners WHERE id = ?", pool.partner_id);
  if (!org || org.status !== "active") return { ok: false as const, error: "The organisation account is not active." };
  const list = [...new Set(emails.map((e) => e.trim().toLowerCase()))].filter(Boolean);
  if (!list.length) return { ok: false as const, error: "Enter at least one email address." };
  if (list.length > MAX_EMAILS_PER_REQUEST) return { ok: false as const, error: `Invite at most ${MAX_EMAILS_PER_REQUEST} people at a time.` };

  const skipped: { email: string; reason: string }[] = [];
  const fresh: string[] = [];
  const resend: SeatRow[] = [];
  for (const email of list) {
    if (!isValidEmail(email)) { skipped.push({ email, reason: "not a valid email address" }); continue; }
    const seat = await first<SeatRow>("SELECT * FROM licence_seats WHERE pool_id = ? AND email = ? AND status != 'revoked' ORDER BY invited_at DESC LIMIT 1", pool.id, email);
    if (seat?.status === "claimed") { skipped.push({ email, reason: "already claimed a place" }); continue; }
    if (seat?.status === "invited") { resend.push(seat); continue; }
    fresh.push(email);
  }
  const usage = await poolUsage(pool);
  if (fresh.length > usage.available) {
    return { ok: false as const, error: `Only ${usage.available} place${usage.available === 1 ? "" : "s"} left in this licence; ${fresh.length} new invitation${fresh.length === 1 ? "" : "s"} requested. Nobody was invited.` };
  }
  const t = Date.now();
  for (const email of fresh) {
    const id = newId("seat_");
    const token = randomToken(24);
    await run(
      "INSERT INTO licence_seats (id, pool_id, email, user_id, status, token_hash, invited_at) VALUES (?, ?, ?, NULL, 'invited', ?, ?)",
      id, pool.id, email, await sha256Hex(token), t,
    );
    await sendSeatInvite(id, token, email, org.name, pool.product);
  }
  for (const seat of resend) {
    const token = randomToken(24);
    await run("UPDATE licence_seats SET token_hash = ?, invited_at = ? WHERE id = ? AND status = 'invited'", await sha256Hex(token), t, seat.id);
    await sendSeatInvite(seat.id, token, seat.email!, org.name, pool.product);
  }
  await audit(actorId, "licence_pool.invite", pool.id, { invited: fresh.length, resent: resend.length, skipped: skipped.length });
  return { ok: true as const, invited: fresh.length, resent: resend.length, skipped };
}

async function sendSeatInvite(seatId: string, token: string, email: string, orgName: string, product: Product) {
  const t = Date.now();
  const expires = t + SEAT_INVITE_DAYS * DAY;
  const existing = await first<{ id: string }>("SELECT id FROM users WHERE email = ?", email);
  const login = randomToken(32);
  await run(
    "INSERT INTO login_tokens (token_hash, email, name, purpose, redirect, created_at, expires_at, meta_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    await sha256Hex(login), email, null, existing ? "login" : "register", `/group/claim?s=${seatId}&t=${token}`, t, expires,
    JSON.stringify({ name: email.split("@")[0], years: 0, listed: false, marketing: false }),
  );
  await sendEmail("group-invite", email, { org: orgName, product: PRODUCT_NAMES[product], expires: fmtDate(expires), url: appUrl(`/auth/verify?token=${encodeURIComponent(login)}`) }, existing?.id ?? null);
}

// ------------------------------------------------------------------ claiming

async function alreadyEnrolled(userId: string) {
  return !!(await first("SELECT 1 FROM enrolments WHERE user_id = ? AND course_id = ? AND status = 'active'", userId, COURSE_ID));
}

/** A claim link's seat, for the claim page (no secrets returned). */
export async function seatForClaim(seatId: string, token: string) {
  const seat = await first<SeatRow>("SELECT * FROM licence_seats WHERE id = ?", seatId);
  if (!seat || !seat.token_hash || seat.token_hash !== (await sha256Hex(token))) return null;
  const pool = await getPool(seat.pool_id);
  const org = pool ? await first<{ name: string; status: string }>("SELECT name, status FROM partners WHERE id = ?", pool.partner_id) : null;
  if (!pool || !org) return null;
  return { seat, pool, org };
}

async function grant(seatId: string, pool: PoolRow, userId: string) {
  await fulfilEnrolment({ userId, amount: 0, total: 0, provider: "licence", providerRef: `lic_${seatId}`, product: pool.product, plan: "upfront" });
  await run("UPDATE enrolments SET licence_pool_id = ? WHERE user_id = ? AND course_id = ?", pool.id, userId, COURSE_ID);
}

async function checkClaimant(pool: PoolRow, user: { id: string }): Promise<string | null> {
  const unusable = poolUsable(pool);
  if (unusable) return unusable;
  const org = await first<{ status: string }>("SELECT status FROM partners WHERE id = ?", pool.partner_id);
  if (org?.status !== "active") return "This organisation's group licence is not available at the moment.";
  if (await first("SELECT 1 FROM licence_seats WHERE pool_id = ? AND user_id = ? AND status = 'claimed'", pool.id, user.id)) return "You have already claimed a place from this organisation.";
  if (await alreadyEnrolled(user.id)) return "You are already enrolled on the programme, so a group place is not needed. Your organisation can offer it to someone else.";
  return null;
}

/** Claim an invited seat (the link must be used by the invited email address). */
export async function claimSeat(seatId: string, token: string, user: { id: string; email: string }, shareConsent: boolean): Promise<{ ok: true; poolId: string } | Fail> {
  const found = await seatForClaim(seatId, token);
  if (!found || found.seat.status !== "invited") return { ok: false, error: "This invitation is not valid. It may have been claimed, withdrawn or replaced by a newer email." };
  const { seat, pool } = found;
  if (seat.invited_at + SEAT_INVITE_DAYS * DAY < Date.now()) return { ok: false, error: "This invitation has expired. Ask your organisation to send a new one." };
  if (seat.email !== user.email.toLowerCase()) return { ok: false, error: "Sign in with the email address the invitation was sent to." };
  const problem = await checkClaimant(pool, user);
  if (problem) return { ok: false, error: problem };
  const t = Date.now();
  const r = await run(
    "UPDATE licence_seats SET status = 'claimed', user_id = ?, claimed_at = ?, token_hash = NULL, share_consent_at = ? WHERE id = ? AND status = 'invited'",
    user.id, t, shareConsent && pool.share_progress ? t : null, seat.id,
  );
  if (!(r.meta.changes ?? 0)) return { ok: false, error: "This invitation has already been used." };
  await grant(seat.id, pool, user.id);
  await audit(user.id, "licence_seat.claim", seat.id, { pool: pool.id, consent: !!(shareConsent && pool.share_progress) });
  return { ok: true, poolId: pool.id };
}

// ------------------------------------------------------------------ access codes

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no I, O, 0 or 1
export const normaliseCode = (s: unknown) => String(s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 20);
export const formatCode = (c: string) => c.replace(/(.{5})(?=.)/g, "$1-");

function randomCode(n = 10) {
  // 256 is a multiple of 32, so taking the low five bits is unbiased.
  return [...crypto.getRandomValues(new Uint8Array(n))].map((b) => CODE_ALPHABET[b & 31]).join("");
}

/** Generate an access code for up to `maxUses` people, within the pool's available places. */
export async function createAccessCode(poolId: string, maxUses: number, expiresAt: number | null, actorId: string | null): Promise<{ ok: true; code: string } | Fail> {
  const pool = await getPool(poolId);
  if (!pool) return { ok: false, error: "Group licence not found." };
  const unusable = poolUsable(pool);
  if (unusable) return { ok: false, error: unusable };
  const n = Math.floor(maxUses);
  if (!(n >= 1 && n <= 1000)) return { ok: false, error: "A code can be used by between 1 and 1,000 people." };
  if (expiresAt !== null && (!Number.isFinite(expiresAt) || expiresAt <= Date.now())) return { ok: false, error: "Choose an expiry date in the future." };
  if (pool.expires_at && expiresAt && expiresAt > pool.expires_at) expiresAt = pool.expires_at;
  const usage = await poolUsage(pool);
  if (n > usage.available) return { ok: false, error: `Only ${usage.available} place${usage.available === 1 ? "" : "s"} left in this licence.` };
  for (let i = 0; i < 6; i++) {
    const code = randomCode(10);
    const r = await run(
      "INSERT OR IGNORE INTO access_codes (code, pool_id, max_uses, uses, expires_at, active, created_at) VALUES (?, ?, ?, 0, ?, 1, ?)",
      code, pool.id, n, expiresAt ?? pool.expires_at ?? null, Date.now(),
    );
    if (r.meta.changes) {
      await audit(actorId, "access_code.create", pool.id, { uses: n });
      return { ok: true, code };
    }
  }
  return { ok: false, error: "Could not generate a code. Please try again." };
}

/** Deactivate a code: its unused places return to the pool. Places already redeemed are unaffected. */
export async function deactivateCode(code: string, poolId: string, actorId: string | null) {
  const r = await run("UPDATE access_codes SET active = 0 WHERE code = ? AND pool_id = ?", normaliseCode(code), poolId);
  if (r.meta.changes) await audit(actorId, "access_code.deactivate", poolId);
  return !!r.meta.changes;
}

/** Code details for the redeem page (organisation name and product only). */
export async function describeCode(raw: string) {
  const code = normaliseCode(raw);
  if (code.length < 6) return null;
  const c = await first<CodeRow>("SELECT * FROM access_codes WHERE code = ?", code);
  const pool = c ? await getPool(c.pool_id) : null;
  const org = pool ? await first<{ name: string; status: string }>("SELECT name, status FROM partners WHERE id = ?", pool.partner_id) : null;
  if (!c || !pool || !org) return null;
  return { code: c, pool, org };
}

/** Redeem an access code: checks code, expiry, pool, one place per person per pool, and existing enrolment. */
export async function redeemCode(raw: string, user: { id: string }, shareConsent: boolean): Promise<{ ok: true; poolId: string; org: string } | Fail> {
  const found = await describeCode(raw);
  const invalid = { ok: false as const, error: "That code is not valid. Check it and try again." };
  if (!found) return invalid;
  const { code, pool, org } = found;
  const t = Date.now();
  if (!code.active) return invalid;
  if (code.expires_at && code.expires_at < t) return { ok: false, error: "That code has expired." };
  if (code.uses >= code.max_uses) return { ok: false, error: "That code has already been used by the agreed number of people." };
  const problem = await checkClaimant(pool, user);
  if (problem) return { ok: false, error: problem };
  // Take one use atomically: concurrent redemptions cannot exceed max_uses.
  const took = await run("UPDATE access_codes SET uses = uses + 1 WHERE code = ? AND active = 1 AND uses < max_uses", code.code);
  if (!(took.meta.changes ?? 0)) return { ok: false, error: "That code has already been used by the agreed number of people." };
  const seatId = newId("seat_");
  await run(
    "INSERT INTO licence_seats (id, pool_id, email, user_id, status, token_hash, share_consent_at, invited_at, claimed_at) VALUES (?, ?, NULL, ?, 'claimed', NULL, ?, ?, ?)",
    seatId, pool.id, user.id, shareConsent && pool.share_progress ? t : null, t, t,
  );
  await grant(seatId, pool, user.id);
  await audit(user.id, "access_code.redeem", pool.id, { seat: seatId, consent: !!(shareConsent && pool.share_progress) });
  return { ok: true, poolId: pool.id, org: org.name };
}

// ------------------------------------------------------------------ revocation

/**
 * Revoke a seat. An unclaimed invitation is withdrawn and its place returns to the pool. A claimed seat
 * stops being reported to the organisation, but the learner keeps the enrolment already granted and the
 * place is not returned.
 */
export async function revokeSeat(seatId: string, poolId: string, actorId: string | null): Promise<{ ok: true; wasClaimed: boolean } | Fail> {
  const seat = await first<SeatRow>("SELECT * FROM licence_seats WHERE id = ? AND pool_id = ?", seatId, poolId);
  if (!seat) return { ok: false, error: "Seat not found." };
  if (seat.status === "revoked") return { ok: false, error: "This seat has already been revoked." };
  await run("UPDATE licence_seats SET status = 'revoked', token_hash = NULL, share_consent_at = NULL WHERE id = ?", seat.id);
  await audit(actorId, "licence_seat.revoke", seat.id, { pool: poolId, wasClaimed: seat.status === "claimed" });
  return { ok: true, wasClaimed: seat.status === "claimed" };
}

/** A learner withdraws consent to individual progress sharing (aggregate counts continue). */
export async function withdrawConsent(userId: string, seatId: string) {
  const r = await run("UPDATE licence_seats SET share_consent_at = NULL WHERE id = ? AND user_id = ?", seatId, userId);
  if (r.meta.changes) await audit(userId, "licence_seat.consent_withdrawn", seatId);
  return !!r.meta.changes;
}

/** A learner's group places (for their own account page). */
export async function seatsForUser(userId: string) {
  return all<{ id: string; pool_id: string; org: string; share_progress: number; share_consent_at: number | null; claimed_at: number | null }>(
    `SELECT s.id, s.pool_id, p.name AS org, l.share_progress, s.share_consent_at, s.claimed_at FROM licence_seats s
     JOIN licence_pools l ON l.id = s.pool_id JOIN partners p ON p.id = l.partner_id WHERE s.user_id = ? AND s.status = 'claimed'`, userId,
  );
}

// ------------------------------------------------------------------ reporting

export interface PoolProgress {
  invited: number; enrolled: number; started: number; certified: number; cpdParticipants: number;
  /** Learners by number of modules completed (index = modules completed). */
  modulesDistribution: number[];
  totalModules: number; totalLessons: number;
  consented: number;
  learners: { name: string; invitedEmail: string | null; lessonsCompleted: number; modulesCompleted: number; lastActive: number | null; certifiedAt: number | null; cpdUnits: number; claimedAt: number | null }[];
}

/**
 * Progress of a pool's learners. Aggregates cover every claimed seat; `learners` lists only those who
 * consented to share, and only while the pool's agreement allows individual reporting.
 */
export async function poolProgress(poolId: string): Promise<PoolProgress> {
  const pool = await getPool(poolId);
  const totalModules = MODULES.length;
  const totalLessons = MODULES.reduce((a, m) => a + m.lessons.length, 0);
  const empty: PoolProgress = { invited: 0, enrolled: 0, started: 0, certified: 0, cpdParticipants: 0, modulesDistribution: Array(totalModules + 1).fill(0), totalModules, totalLessons, consented: 0, learners: [] };
  if (!pool) return empty;
  const seats = await all<{ id: string; user_id: string | null; email: string | null; status: string; share_consent_at: number | null; claimed_at: number | null }>(
    "SELECT id, user_id, email, status, share_consent_at, claimed_at FROM licence_seats WHERE pool_id = ? AND status IN ('invited','claimed')", pool.id,
  );
  const claimed = seats.filter((s) => s.status === "claimed" && s.user_id);
  const out = { ...empty, invited: seats.filter((s) => s.status === "invited").length, enrolled: claimed.length };
  if (!claimed.length) return out;

  const ids = claimed.map((s) => s.user_id!);
  const inList = (n: number) => Array(n).fill("?").join(",");
  // Chunk to stay well inside D1's bound-parameter limit.
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += 80) chunks.push(ids.slice(i, i + 80));
  const lessonRows: { user_id: string; module_id: string; done: number; last: number }[] = [];
  const certRows: { user_id: string; issued_at: number }[] = [];
  const cpdRows: { user_id: string; n: number }[] = [];
  const startRows: { user_id: string; last: number }[] = [];
  for (const c of chunks) {
    const [l, s, ce, cp] = await Promise.all([
      all<{ user_id: string; module_id: string; done: number; last: number }>(
        `SELECT user_id, module_id, SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS done, MAX(updated_at) AS last
         FROM lesson_progress WHERE user_id IN (${inList(c.length)}) GROUP BY user_id, module_id`, ...c,
      ),
      all<{ user_id: string; last: number }>(`SELECT user_id, MAX(updated_at) AS last FROM lesson_progress WHERE user_id IN (${inList(c.length)}) GROUP BY user_id`, ...c),
      all<{ user_id: string; issued_at: number }>(`SELECT user_id, issued_at FROM certificates WHERE status = 'valid' AND course_id = ? AND user_id IN (${inList(c.length)})`, COURSE_ID, ...c),
      all<{ user_id: string; n: number }>(`SELECT user_id, COUNT(DISTINCT unit_id) AS n FROM cpd_completions WHERE user_id IN (${inList(c.length)}) GROUP BY user_id`, ...c),
    ]);
    lessonRows.push(...l); startRows.push(...s); certRows.push(...ce); cpdRows.push(...cp);
  }
  const moduleSize = new Map(MODULES.map((m) => [m.id, m.lessons.length]));
  const per = new Map<string, { lessons: number; modules: number }>();
  for (const r of lessonRows) {
    const p = per.get(r.user_id) ?? { lessons: 0, modules: 0 };
    p.lessons += r.done;
    const size = moduleSize.get(r.module_id);
    if (size && r.done >= size) p.modules += 1;
    per.set(r.user_id, p);
  }
  const certs = new Map(certRows.map((r) => [r.user_id, r.issued_at]));
  const cpd = new Map(cpdRows.map((r) => [r.user_id, r.n]));
  const last = new Map(startRows.map((r) => [r.user_id, r.last]));
  for (const id of ids) {
    const m = Math.min(totalModules, per.get(id)?.modules ?? 0);
    out.modulesDistribution[m] += 1;
  }
  out.started = ids.filter((id) => last.has(id)).length;
  out.certified = ids.filter((id) => certs.has(id)).length;
  out.cpdParticipants = ids.filter((id) => (cpd.get(id) ?? 0) > 0).length;

  if (pool.share_progress) {
    const consenting = claimed.filter((s) => s.share_consent_at);
    out.consented = consenting.length;
    if (consenting.length) {
      const names = new Map<string, string>();
      for (let i = 0; i < consenting.length; i += 80) {
        const c = consenting.slice(i, i + 80).map((s) => s.user_id!);
        for (const r of await all<{ id: string; name: string }>(`SELECT id, name FROM users WHERE id IN (${inList(c.length)})`, ...c)) names.set(r.id, r.name);
      }
      out.learners = consenting.map((s) => ({
        name: names.get(s.user_id!) ?? "Learner",
        invitedEmail: s.email, // entered by the organisation itself; null for code redemptions
        lessonsCompleted: per.get(s.user_id!)?.lessons ?? 0,
        modulesCompleted: Math.min(totalModules, per.get(s.user_id!)?.modules ?? 0),
        lastActive: last.get(s.user_id!) ?? null,
        certifiedAt: certs.get(s.user_id!) ?? null,
        cpdUnits: cpd.get(s.user_id!) ?? 0,
        claimedAt: s.claimed_at,
      })).sort((a, b) => a.name.localeCompare(b.name));
    }
  }
  return out;
}

/** Aggregate progress across all of an organisation's pools. */
export async function orgProgress(partnerId: string) {
  const pools = await poolsFor(partnerId);
  const parts = await Promise.all(pools.map((p) => poolProgress(p.id)));
  return parts.reduce(
    (a, p) => ({ invited: a.invited + p.invited, enrolled: a.enrolled + p.enrolled, started: a.started + p.started, certified: a.certified + p.certified, cpdParticipants: a.cpdParticipants + p.cpdParticipants }),
    { invited: 0, enrolled: 0, started: 0, certified: 0, cpdParticipants: 0 },
  );
}
