/**
 * DEPRECATED compatibility shim. Annual revalidation (profile confirmation, code reaffirmation
 * and a knowledge quiz) has been replaced by the annual CPD programme (src/lib/server/cpd.ts).
 * These exports only keep older pages compiling; new code should use getMemberStatus() and
 * cpd.ts directly. /revalidation redirects to /cpd.
 */
import { all } from "./db";
import { getMemberStatus, type MemberStatus } from "./status";

export interface RevalidationEligibility {
  status: MemberStatus;
  /** True when CPD is outstanding for the current period (or the certification has lapsed) and the member can act on it. */
  eligible: boolean;
  reason: "not-certified" | "no-membership" | "not-yet" | null;
  opensAt: number | null;
}

export async function revalidationEligibility(userId: string): Promise<RevalidationEligibility> {
  const st = await getMemberStatus(userId);
  if (!st.certificate) return { status: st, eligible: false, reason: "not-certified", opensAt: null };
  if (!st.subscriptionActive) return { status: st, eligible: false, reason: "no-membership", opensAt: null };
  return { status: st, eligible: st.lapsed || !st.requirementMet, reason: null, opensAt: null };
}

/** Renewals and reinstatements of the annual certification period, newest first. */
export async function revalidationHistory(userId: string) {
  const rows = await all<{ starts_at: number; ends_at: number }>(
    "SELECT starts_at, ends_at FROM certification_periods WHERE user_id = ? AND reason IN ('renewed', 'reinstated') ORDER BY starts_at DESC LIMIT 20",
    userId,
  );
  return rows.map((r) => ({ completed_at: r.starts_at, valid_until: r.ends_at }));
}
