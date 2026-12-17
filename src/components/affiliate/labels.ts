/** Display labels shared by the affiliate dashboard pages and the statement CSV. */
const PRODUCTS: Record<string, string> = { certification: "ALA Certification", complete: "ALA Complete", membership: "Membership", other: "Other" };
const ENTRIES: Record<string, string> = { accrual: "Commission", refund: "Refund adjustment", chargeback: "Chargeback adjustment", "dispute-release": "Dispute released", manual: "Manual adjustment" };
const STATUSES: Record<string, string> = { pending: "Pending", approved: "Approved", payable: "In payout", paid: "Paid", reversed: "Reversed", disputed: "On hold (disputed)" };
const PAYOUTS: Record<string, string> = { draft: "Being prepared", approved: "Approved", exported: "Sent to bank", paid: "Paid", failed: "Failed", cancelled: "Cancelled" };

export const productLabel = (p: string | null | undefined) => (p ? PRODUCTS[p] ?? p : "—");
export const entryLabel = (e: string) => ENTRIES[e] ?? e;
export const statusLabel = (s: string) => STATUSES[s] ?? s;
export const payoutStatusLabel = (s: string) => PAYOUTS[s] ?? s;
