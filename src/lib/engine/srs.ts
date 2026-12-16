/** SM-2 variant used for flashcards and revision questions. Pure and deterministic. */
export interface SrsState { ease: number; interval: number; reps: number; lapses: number }
export type SrsGrade = 0 | 1 | 2 | 3; // again, hard, good, easy

export const SRS_MAX_INTERVAL_DAYS = 180;

export function srsNext(cur: Partial<SrsState> | null | undefined, grade: SrsGrade): SrsState {
  let ease = cur?.ease ?? 2.5, interval = cur?.interval ?? 0, reps = cur?.reps ?? 0, lapses = cur?.lapses ?? 0;
  if (grade === 0) {
    reps = 0;
    lapses++;
    interval = 1;
    ease = Math.max(1.3, ease - 0.2);
  } else {
    reps++;
    interval = reps === 1 ? 1 : reps === 2 ? 3 : Math.round(interval * ease * (grade === 1 ? 0.8 : grade === 3 ? 1.3 : 1));
    ease = Math.min(3, Math.max(1.3, ease + (grade === 1 ? -0.15 : grade === 3 ? 0.15 : 0.05)));
  }
  return { ease, interval: Math.min(interval, SRS_MAX_INTERVAL_DAYS), reps, lapses };
}
