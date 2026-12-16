import { all, first } from "./db";
import { getSettings } from "./settings";
import { cpdState, type CpdState } from "../engine/cpd-period";

export const COURSE_ID = "acla";

export interface MemberStatus {
  enrolled: boolean;
  /** The earned qualification: permanent and historical (unless revoked). */
  certificate: { credential_id: string; issued_at: number; holder_name: string; status: string; exam_score: number | null } | null;
  subscription: { id: string; plan: string; status: string; current_period_end: number | null; cancel_at_period_end: number; provider_sub_id: string | null } | null;
  /** Active membership (paid monthly/annual, or the months included with ALA Complete). */
  subscriptionActive: boolean;
  /** End of the current annual certification period (verifications.valid_until). */
  verificationValidUntil: number | null;
  /** Last renewal or reinstatement (historically: last revalidation). */
  lastRevalidatedAt: number | null;
  /** The annual certification period is current (not ended, or ended with the requirement met and renewal pending). */
  verificationValid: boolean;
  /** "Active ALA Certified": certificate + active membership + current certification period. */
  activeVerified: boolean;
  /** Certified, but the certification period has lapsed and the member has an active membership (action needed). */
  needsRevalidation: boolean;
  // ---- annual CPD
  cpdRequired: number;
  cpdCompletedThisPeriod: number;
  requirementMet: boolean;
  periodStart: number | null;
  periodEnd: number | null;
  /** Certified holder whose certification period has ended without renewal. */
  lapsed: boolean;
  cpdState: CpdState;
  /** Public tier: active (Active ALA Certified) · certified (earned, not currently active) · free. */
  tier: "free" | "certified" | "active";
}

/**
 * Certification (historical), membership and the annual certification period are independent
 * attributes; the public "active" tier is derived from all three, server-side only.
 */
export async function getMemberStatus(userId: string): Promise<MemberStatus> {
  const s = await getSettings();
  const [enr, cert, sub, ver] = await Promise.all([
    first<{ status: string }>("SELECT status FROM enrolments WHERE user_id = ? AND course_id = ?", userId, COURSE_ID),
    first<MemberStatus["certificate"]>("SELECT credential_id, issued_at, holder_name, status, exam_score FROM certificates WHERE user_id = ? AND course_id = ? AND status = 'valid'", userId, COURSE_ID),
    first<NonNullable<MemberStatus["subscription"]>>(
      "SELECT id, plan, status, current_period_end, cancel_at_period_end, provider_sub_id FROM subscriptions WHERE user_id = ? ORDER BY CASE WHEN status IN ('active','trialing','past_due') THEN 0 ELSE 1 END, updated_at DESC LIMIT 1",
      userId,
    ),
    first<{ valid_from: number | null; valid_until: number | null; last_revalidated_at: number | null }>("SELECT valid_from, valid_until, last_revalidated_at FROM verifications WHERE user_id = ?", userId),
  ]);
  const t = Date.now();
  const graceMs = s.revalidation.pastDueGraceDays * 86_400_000;
  const periodEnd = sub?.current_period_end ?? 0;
  const subscriptionActive =
    !!sub &&
    ((["active", "trialing"].includes(sub.status) && (periodEnd === 0 || periodEnd > t - 86_400_000)) ||
      (sub.status === "past_due" && periodEnd + graceMs > t) ||
      (sub.status === "canceled" && periodEnd > t));

  const period = ver?.valid_from && ver?.valid_until ? { start: ver.valid_from, end: ver.valid_until } : null;
  const rows = period
    ? await all<{ unit_id: string; completed_at: number }>(
        "SELECT unit_id, completed_at FROM (SELECT unit_id, MIN(completed_at) AS completed_at FROM cpd_completions WHERE user_id = ? GROUP BY unit_id) WHERE completed_at >= ? AND completed_at < ?",
        userId, period.start, period.end,
      )
    : [];
  const completions = rows.map((r) => ({ unitId: r.unit_id, at: r.completed_at }));
  const required = s.cpd.unitsRequired;
  const cpdCompletedThisPeriod = new Set(rows.map((r) => r.unit_id)).size;
  const state = cpdState({ now: t, certified: !!cert, period, completions, required, membershipActive: subscriptionActive });
  const verificationValid = state === "active-met" || state === "active-due" || state === "renewal-pending";
  const activeVerified = !!cert && subscriptionActive && verificationValid;
  const lapsed = !!cert && state === "lapsed";
  return {
    enrolled: enr?.status === "active",
    certificate: cert,
    subscription: sub,
    subscriptionActive,
    verificationValidUntil: ver?.valid_until ?? null,
    lastRevalidatedAt: ver?.last_revalidated_at ?? null,
    verificationValid,
    activeVerified,
    needsRevalidation: lapsed && subscriptionActive,
    cpdRequired: required,
    cpdCompletedThisPeriod,
    requirementMet: cpdCompletedThisPeriod >= required,
    periodStart: period?.start ?? null,
    periodEnd: period?.end ?? null,
    lapsed,
    cpdState: state,
    tier: activeVerified ? "active" : cert ? "certified" : "free",
  };
}
