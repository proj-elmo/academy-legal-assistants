import { first } from "./db";
import { getSettings } from "./settings";

export const COURSE_ID = "acla";

export interface MemberStatus {
  enrolled: boolean;
  certificate: { credential_id: string; issued_at: number; holder_name: string; status: string; exam_score: number | null } | null;
  subscription: { id: string; plan: string; status: string; current_period_end: number | null; cancel_at_period_end: number; provider_sub_id: string | null } | null;
  subscriptionActive: boolean;
  verificationValidUntil: number | null;
  lastRevalidatedAt: number | null;
  verificationValid: boolean;
  activeVerified: boolean;
  needsRevalidation: boolean;
  tier: "free" | "certified" | "active";
}

/**
 * Certification, subscription status and annual verification validity are independent
 * attributes; the public "active" tier is derived from all three, server-side only.
 */
export async function getMemberStatus(userId: string): Promise<MemberStatus> {
  const s = await getSettings();
  const [enr, cert, sub, ver] = await Promise.all([
    first<{ status: string }>("SELECT status FROM enrolments WHERE user_id = ? AND course_id = ?", userId, COURSE_ID),
    first<MemberStatus["certificate"]>("SELECT credential_id, issued_at, holder_name, status, exam_score FROM certificates WHERE user_id = ? AND course_id = ? AND status = 'valid'", userId, COURSE_ID),
    first<NonNullable<MemberStatus["subscription"]>>(
      "SELECT id, plan, status, current_period_end, cancel_at_period_end, provider_sub_id FROM subscriptions WHERE user_id = ? ORDER BY updated_at DESC LIMIT 1",
      userId,
    ),
    first<{ valid_until: number | null; last_revalidated_at: number | null }>("SELECT valid_until, last_revalidated_at FROM verifications WHERE user_id = ?", userId),
  ]);
  const t = Date.now();
  const graceMs = s.revalidation.pastDueGraceDays * 86_400_000;
  const periodEnd = sub?.current_period_end ?? 0;
  const subscriptionActive =
    !!sub &&
    ((["active", "trialing"].includes(sub.status) && (periodEnd === 0 || periodEnd > t - 86_400_000)) ||
      (sub.status === "past_due" && periodEnd + graceMs > t) ||
      (sub.status === "canceled" && periodEnd > t));
  const verificationValid = !!ver?.valid_until && ver.valid_until > t;
  const activeVerified = !!cert && subscriptionActive && verificationValid;
  return {
    enrolled: enr?.status === "active",
    certificate: cert,
    subscription: sub,
    subscriptionActive,
    verificationValidUntil: ver?.valid_until ?? null,
    lastRevalidatedAt: ver?.last_revalidated_at ?? null,
    verificationValid,
    activeVerified,
    needsRevalidation: !!cert && subscriptionActive && !verificationValid,
    tier: activeVerified ? "active" : cert ? "certified" : "free",
  };
}
