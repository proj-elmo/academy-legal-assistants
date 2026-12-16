import { first } from "./db";
import { getSettings } from "./settings";
import { getMemberStatus } from "./status";
import { submitAssessment, type AssessmentRow } from "./assessment";

/** Revalidation (annual reassessment) is open to certified members in the window before expiry, or once lapsed. */
export async function revalidationEligibility(userId: string): Promise<{ ok: boolean; reason: string }> {
  const s = await getSettings();
  const st = await getMemberStatus(userId);
  if (!st.certificate) return { ok: false, reason: "The annual reassessment is for certified members." };
  const until = st.verificationValidUntil;
  if (st.needsRevalidation || !until || until - Date.now() <= s.revalidation.windowDays * 86_400_000) return { ok: true, reason: "" };
  return { ok: false, reason: "Your reassessment window has not opened yet." };
}

const GRACE_MS = 90_000;

/** If a timed attempt is past its deadline and grace period, mark it now (server-side timeout). */
export async function closeIfExpired(userId: string, row: AssessmentRow): Promise<boolean> {
  if (row.status !== "in_progress" || !row.deadline_at) return false;
  if (Date.now() <= row.deadline_at + GRACE_MS) return false;
  await submitAssessment(userId, row.id, true);
  return true;
}

export async function openAttempt(userId: string, kind: string, ref: string | null) {
  return first<AssessmentRow>("SELECT * FROM assessments WHERE user_id = ? AND kind = ? AND COALESCE(ref, '') = ? AND status = 'in_progress' ORDER BY started_at DESC LIMIT 1", userId, kind, ref ?? "");
}
