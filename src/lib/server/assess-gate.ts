import { first } from "./db";
import { submitAssessment, type AssessmentRow } from "./assessment";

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
