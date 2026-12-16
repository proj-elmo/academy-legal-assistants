import { all, first, run } from "./db";
import { newId } from "./crypto";
import { getSettings } from "./settings";
import { getMemberStatus, type MemberStatus } from "./status";
import { refreshProfileTier } from "./directory";
import { sendEmail } from "./email";
import { audit } from "./security";
import { track } from "./analytics";
import { addMonths, DAY_MS, fmtDate } from "./time";

/**
 * Annual revalidation for Active Verification holders. Three steps — confirm profile
 * details, re-affirm the code of conduct, pass the knowledge reassessment — after which
 * verification is extended by twelve months from the later of now and the current expiry.
 */

export interface RevalidationRow {
  id: string;
  user_id: string;
  started_at: number;
  profile_confirmed_at: number | null;
  code_affirmed_at: number | null;
  assessment_id: string | null;
  completed_at: number | null;
  passed: number | null;
  valid_until: number | null;
}

export interface RevalidationEligibility {
  status: MemberStatus;
  eligible: boolean;
  /** Why the user cannot revalidate now (when not eligible). */
  reason: "not-certified" | "no-membership" | "not-yet" | null;
  opensAt: number | null;
}

export async function revalidationEligibility(userId: string): Promise<RevalidationEligibility> {
  const s = await getSettings();
  const st = await getMemberStatus(userId);
  if (!st.certificate) return { status: st, eligible: false, reason: "not-certified", opensAt: null };
  if (!st.subscriptionActive) return { status: st, eligible: false, reason: "no-membership", opensAt: null };
  const until = st.verificationValidUntil;
  if (st.verificationValid && until) {
    const opensAt = until - s.revalidation.windowDays * DAY_MS;
    if (Date.now() < opensAt) return { status: st, eligible: false, reason: "not-yet", opensAt };
  }
  return { status: st, eligible: true, reason: null, opensAt: null };
}

export async function openRevalidation(userId: string): Promise<RevalidationRow | null> {
  return first<RevalidationRow>("SELECT * FROM revalidations WHERE user_id = ? AND completed_at IS NULL ORDER BY started_at DESC LIMIT 1", userId);
}

export async function startOrResumeRevalidation(userId: string): Promise<RevalidationRow> {
  const open = await openRevalidation(userId);
  if (open) return open;
  const id = newId("rv_");
  await run("INSERT INTO revalidations (id, user_id, started_at) VALUES (?, ?, ?)", id, userId, Date.now());
  await track("revalidation_started", { userId });
  return (await first<RevalidationRow>("SELECT * FROM revalidations WHERE id = ?", id))!;
}

export async function revalidationHistory(userId: string) {
  return all<{ completed_at: number; valid_until: number }>(
    "SELECT completed_at, valid_until FROM revalidations WHERE user_id = ? AND passed = 1 AND completed_at IS NOT NULL ORDER BY completed_at DESC LIMIT 20",
    userId,
  );
}

export type CompletionResult =
  | { ok: true; validUntil: number; already?: boolean }
  | { ok: false; reason: "not-found" | "not-submitted" | "failed" | "steps-incomplete" | "not-eligible" };

/**
 * Record the outcome of a submitted revalidation assessment. Idempotent: safe to call from
 * submitAssessment and again from the revalidation page.
 */
export async function completeRevalidation(userId: string, assessmentId: string): Promise<CompletionResult> {
  const a = await first<{ id: string; kind: string; status: string; passed: number | null; submitted_at: number | null }>(
    "SELECT id, kind, status, passed, submitted_at FROM assessments WHERE id = ? AND user_id = ?",
    assessmentId, userId,
  );
  if (!a || a.kind !== "revalidation") return { ok: false, reason: "not-found" };
  if (a.status !== "submitted") return { ok: false, reason: "not-submitted" };

  const done = await first<RevalidationRow>("SELECT * FROM revalidations WHERE user_id = ? AND assessment_id = ? AND completed_at IS NOT NULL", userId, assessmentId);
  if (done) return done.passed ? { ok: true, validUntil: done.valid_until ?? 0, already: true } : { ok: false, reason: "failed" };

  let row = await first<RevalidationRow>("SELECT * FROM revalidations WHERE user_id = ? AND assessment_id = ?", userId, assessmentId);
  if (!row) row = await openRevalidation(userId);
  if (!row || !row.profile_confirmed_at || !row.code_affirmed_at) return { ok: false, reason: "steps-incomplete" };
  if (!row.assessment_id) await run("UPDATE revalidations SET assessment_id = ? WHERE id = ?", assessmentId, row.id);

  if (!a.passed) {
    // Keep the revalidation open so the holder can retake the reassessment; steps 1–2 stand.
    await run("UPDATE revalidations SET assessment_id = NULL, passed = 0 WHERE id = ? AND completed_at IS NULL", row.id);
    await audit(userId, "revalidation.failed", row.id, { assessmentId });
    return { ok: false, reason: "failed" };
  }

  const elig = await revalidationEligibility(userId);
  if (!elig.eligible) return { ok: false, reason: "not-eligible" };

  const t = Date.now();
  const base = Math.max(t, elig.status.verificationValidUntil ?? 0);
  const validUntil = addMonths(base, 12);
  const claimed = await run(
    "UPDATE revalidations SET completed_at = ?, passed = 1, valid_until = ?, assessment_id = ? WHERE id = ? AND completed_at IS NULL",
    t, validUntil, assessmentId, row.id,
  );
  if (!claimed.meta.changes) {
    const r = await first<RevalidationRow>("SELECT * FROM revalidations WHERE id = ?", row.id);
    return { ok: true, validUntil: r?.valid_until ?? validUntil, already: true };
  }
  await run(
    `INSERT INTO verifications (user_id, valid_from, valid_until, last_revalidated_at, updated_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET valid_until = excluded.valid_until, last_revalidated_at = excluded.last_revalidated_at,
       valid_from = COALESCE(verifications.valid_from, excluded.valid_from), updated_at = excluded.updated_at`,
    userId, t, validUntil, t, t,
  );
  await refreshProfileTier(userId);
  await audit(userId, "revalidation.completed", row.id, { validUntil });
  await track("revalidated", { userId });
  const u = await first<{ email: string; name: string }>("SELECT email, name FROM users WHERE id = ?", userId);
  if (u) await sendEmail("revalidation-complete", u.email, { name: u.name, date: fmtDate(validUntil) }, userId);
  return { ok: true, validUntil };
}
