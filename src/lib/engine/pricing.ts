/**
 * Equal monthly instalments that add up exactly to the total. Any odd pence go on the first
 * payment, e.g. £179 in three: £59.68, £59.66, £59.66. Shared by the pricing page and checkout.
 */
export function instalmentSchedule(totalPence: number, count: number): number[] {
  const n = Math.max(1, Math.floor(count));
  const base = Math.floor(totalPence / n);
  const first = totalPence - base * (n - 1);
  return [first, ...Array.from({ length: n - 1 }, () => base)];
}
