/**
 * Annual certification periods and the CPD requirement: pure, deterministic logic shared by
 * the server orchestration (src/lib/server/cpd.ts), the daily cron and the unit tests.
 *
 * Model
 * - The earned qualification (the certificate) is permanent and historical.
 * - "Active ALA Certified" status is current: a valid certificate, an active membership and a
 *   certification period [start, end) that has not ended.
 * - Each period requires `required` distinct CPD units passed with start <= completedAt < end.
 * - At the end of a period: requirement met and membership active → the next period runs
 *   [end, end + 12 months); otherwise the period lapses.
 * - While lapsed: membership active and `required` distinct units passed in the preceding
 *   twelve months → a new period [now, now + 12 months) (reinstatement).
 */

export const DAY = 86_400_000;
export const PERIOD_MONTHS = 12;
/** A period whose requirement is met is still treated as current for this long after it ends, until the daily job rolls it over. */
export const RENEWAL_PENDING_MS = 3 * DAY;

export interface CpdCompletion { unitId: string; at: number }
export interface Period { start: number; end: number }

/** Calendar-month arithmetic in UTC (31 Jan + 1 month → 3 Mar, as Date does; used consistently everywhere). */
export function addMonths(ts: number, months: number): number {
  const d = new Date(ts);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.getTime();
}

export function firstPeriod(certifiedAt: number): Period {
  return { start: certifiedAt, end: addMonths(certifiedAt, PERIOD_MONTHS) };
}

export function nextPeriod(p: Period): Period {
  return { start: p.end, end: addMonths(p.end, PERIOD_MONTHS) };
}

/** Each unit's first pass. A unit counts once, ever: a later pass of the same unit never counts again. */
export function firstPasses(completions: CpdCompletion[]): CpdCompletion[] {
  const m = new Map<string, number>();
  for (const c of completions) m.set(c.unitId, Math.min(m.get(c.unitId) ?? Infinity, c.at));
  return [...m].map(([unitId, at]) => ({ unitId, at }));
}

/** Units whose first pass falls in [from, to). */
export function unitsInWindow(completions: CpdCompletion[], from: number, to: number): string[] {
  return firstPasses(completions).filter((c) => c.at >= from && c.at < to).map((c) => c.unitId);
}

export function countInPeriod(completions: CpdCompletion[], p: Period): number {
  return unitsInWindow(completions, p.start, p.end).length;
}

export function requirementMet(completions: CpdCompletion[], p: Period, required: number): boolean {
  return countInPeriod(completions, p) >= required;
}

export type EndDecision =
  | { action: "none" }
  | { action: "renew"; completed: number; next: Period }
  | { action: "lapse"; completed: number };

/** What should happen to a period at `now`. Nothing happens before the period ends. */
export function decideAtPeriodEnd(o: { now: number; period: Period; completions: CpdCompletion[]; required: number; membershipActive: boolean }): EndDecision {
  if (o.now < o.period.end) return { action: "none" };
  const completed = countInPeriod(o.completions, o.period);
  if (completed >= o.required && o.membershipActive) return { action: "renew", completed, next: nextPeriod(o.period) };
  return { action: "lapse", completed };
}

/** Window used for reinstatement: the twelve months up to and including `now`. */
export function reinstatementWindow(now: number): Period {
  return { start: addMonths(now, -PERIOD_MONTHS), end: now + 1 };
}

export function canReinstate(o: { now: number; completions: CpdCompletion[]; required: number; membershipActive: boolean }): boolean {
  if (!o.membershipActive) return false;
  const w = reinstatementWindow(o.now);
  return unitsInWindow(o.completions, w.start, w.end).length >= o.required;
}

/**
 * The reminder threshold (in days) that applies now, or null. Only the closest threshold that
 * has been crossed is returned, so a member who joins late does not receive every earlier
 * reminder at once. Callers make sending idempotent per (period end, threshold).
 */
export function reminderDue(o: { now: number; periodEnd: number; reminderDays: number[]; met: boolean }): number | null {
  if (o.met || o.now >= o.periodEnd) return null;
  const left = o.periodEnd - o.now;
  const crossed = o.reminderDays.filter((d) => d > 0 && left <= d * DAY).sort((a, b) => a - b);
  return crossed.length ? crossed[0] : null;
}

export type CpdState = "not-certified" | "active-met" | "active-due" | "renewal-pending" | "lapsed" | "no-period";

/** A summary of where a certificate holder stands. `membershipActive` only affects the active/lapsed split. */
export function cpdState(o: { now: number; certified: boolean; period: Period | null; completions: CpdCompletion[]; required: number; membershipActive: boolean }): CpdState {
  if (!o.certified) return "not-certified";
  if (!o.period) return "no-period";
  const met = requirementMet(o.completions, o.period, o.required);
  if (o.now < o.period.end) return met ? "active-met" : "active-due";
  if (met && o.membershipActive && o.now - o.period.end < RENEWAL_PENDING_MS) return "renewal-pending";
  return "lapsed";
}

/** Whole days from `now` until `ts` (negative when past), rounded up. */
export function daysUntil(ts: number, now: number): number {
  return Math.ceil((ts - now) / DAY);
}
