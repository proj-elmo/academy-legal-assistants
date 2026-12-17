/**
 * Pure commission, attribution and risk rules for the affiliate and partnership programme.
 * No I/O: the server modules in src/lib/server/partners use these, and they are unit-tested directly.
 *
 * Money is integer pence; rates are basis points (2500 = 25%).
 */

export const DAY_MS = 86_400_000;

/** Organisation-specific commercial terms. Every field is optional: unset fields fall back to programme defaults. */
export interface PartnerTerms {
  /** Commission percent of eligible net revenue. */
  percent?: number;
  /** Fixed referral fee per new enrolment, paid on the order's first collected payment. */
  fixedFeePence?: number;
  /** Product-specific percent (certification | complete | membership). Overrides `percent` for that product. */
  productPercent?: Record<string, number>;
  /** Volume tiers on eligible enrolments in the trailing 30 days; the highest tier reached applies. */
  volumeTiers?: { minMonthlyEnrolments: number; percent: number }[];
  /** Member discount offered through the partner's codes (record of the agreement; codes are issued by an admin). */
  memberDiscountPercent?: number;
  /** Agreed per-seat price for group licences, by product. */
  bulkSeatPricePence?: Record<string, number>;
  complimentarySeats?: number;
  attributionDays?: number;
  payoutThresholdPence?: number;
  holdDays?: number;
  payoutSchedule?: "monthly" | "quarterly";
  /** Percent on membership renewals by referred members. */
  renewalPercent?: number;
  startsAt?: number | null;
  endsAt?: number | null;
  /** Products this arrangement pays on. Empty or unset = all enrolment products. */
  eligibleProducts?: string[];
  /** ISO country codes the arrangement covers (informational; buyer country is not collected). */
  countries?: string[];
  agreementRef?: string;
  notes?: string;
}

export interface ProgrammeDefaults {
  standardPercent: number;
  maxPercent: number;
  tiers: { id: string; name: string; percent: number; minMonthlyEnrolments: number }[];
  attributionDays: number;
  payoutThresholdPence: number;
  holdDays: number;
  renewalPercent: number;
  membershipPercent: number;
  vatRatePercent: number;
}

export interface PartnerRateInput {
  kind: "affiliate" | "organisation";
  tier?: string | null;
  commissionBps?: number | null;
  terms?: PartnerTerms | null;
}

export type PaymentKind = "enrolment" | "instalment" | "membership-first" | "membership-renewal";

/** Amount net of VAT for a VAT-inclusive price. */
export function netOfVat(grossPence: number, vatRatePercent: number): number {
  if (!vatRatePercent) return grossPence;
  return Math.round((grossPence * 100) / (100 + vatRatePercent));
}

export const pctToBps = (p: number) => Math.round(p * 100);
const clampBps = (bps: number, maxPercent: number) => Math.max(0, Math.min(bps, pctToBps(maxPercent)));

/** The tier an affiliate qualifies for from trailing-30-day eligible enrolments (assigned tier wins if higher). */
export function tierFor(d: ProgrammeDefaults, enrolments30d: number, assigned?: string | null) {
  const sorted = [...d.tiers].sort((a, b) => a.minMonthlyEnrolments - b.minMonthlyEnrolments);
  let earned = sorted[0] ?? { id: "standard", name: "Standard", percent: d.standardPercent, minMonthlyEnrolments: 0 };
  for (const t of sorted) if (enrolments30d >= t.minMonthlyEnrolments) earned = t;
  const fixed = assigned ? d.tiers.find((t) => t.id === assigned) : undefined;
  return fixed && fixed.percent > earned.percent ? fixed : earned;
}

/**
 * Commission rate in basis points for a payment of a given kind and product.
 * Affiliates: individual override, else tier, else standard; always clamped to the programme maximum.
 * Organisations: their terms (product-specific, volume tier, percent), else the programme standard.
 * Renewals pay only the renewal percent (0 by default).
 */
export function rateBps(d: ProgrammeDefaults, p: PartnerRateInput, o: { kind: PaymentKind; product: string; enrolments30d?: number }): number {
  const t = p.terms ?? {};
  if (o.kind === "membership-renewal") return pctToBps(t.renewalPercent ?? d.renewalPercent);
  if (o.kind === "membership-first") return pctToBps(t.productPercent?.membership ?? d.membershipPercent);
  if (p.kind === "organisation") {
    if (t.productPercent?.[o.product] !== undefined) return pctToBps(t.productPercent[o.product]);
    const vt = [...(t.volumeTiers ?? [])].sort((a, b) => a.minMonthlyEnrolments - b.minMonthlyEnrolments).filter((x) => (o.enrolments30d ?? 0) >= x.minMonthlyEnrolments).pop();
    if (vt) return pctToBps(vt.percent);
    return pctToBps(t.percent ?? d.standardPercent);
  }
  if (p.commissionBps !== null && p.commissionBps !== undefined) return clampBps(p.commissionBps, d.maxPercent);
  return clampBps(pctToBps(tierFor(d, o.enrolments30d ?? 0, p.tier).percent), d.maxPercent);
}

/** Commission for one collected payment. The fixed fee is paid once, on the order's first payment. */
export function commissionFor(o: { grossPence: number; vatRatePercent: number; rateBps: number; fixedFeePence?: number; firstPayment: boolean }) {
  const net = netOfVat(o.grossPence, o.vatRatePercent);
  const pct = Math.round((net * o.rateBps) / 10_000);
  const fixed = o.firstPayment ? Math.max(0, o.fixedFeePence ?? 0) : 0;
  return { net, amount: pct + fixed };
}

/**
 * Reversal for a refund: the share of the payment's commission that corresponds to the refunded share,
 * minus what has already been reversed. Returns a non-positive amount (0 when nothing further to reverse).
 */
export function refundReversal(o: { paymentPence: number; refundedTotalPence: number; accruedPence: number; alreadyReversedPence: number }): number {
  if (o.paymentPence <= 0 || o.accruedPence <= 0) return 0;
  const share = Math.min(1, Math.max(0, o.refundedTotalPence / o.paymentPence));
  const target = Math.round(o.accruedPence * share);
  const already = Math.abs(o.alreadyReversedPence);
  const d = Math.max(0, target - already);
  return d === 0 ? 0 : -d;
}

export interface Touch { partnerId: string; at: number; source: "link" | "code" | "partner-page" | "admin"; attributionId?: string | null; campaign?: string | null }

/**
 * Choose the referral for an order. A partner's promotional code used at checkout wins when
 * `codeTakesPrecedence`; otherwise touches inside the window are ranked last- or first-touch.
 */
export function chooseAttribution(touches: Touch[], o: { now: number; windowDays: number; model: "last" | "first"; codeTakesPrecedence: boolean; codeTouch?: Touch | null }): Touch | null {
  if (o.codeTouch && o.codeTakesPrecedence) return o.codeTouch;
  const live = touches.filter((t) => t.at <= o.now && t.at >= o.now - o.windowDays * DAY_MS);
  if (o.codeTouch) live.push(o.codeTouch);
  if (!live.length) return null;
  live.sort((a, b) => a.at - b.at);
  return o.model === "first" ? live[0] : live[live.length - 1];
}

/** Whether commercial terms apply at a moment and to a product. */
export function termsActive(t: PartnerTerms | null | undefined, at: number, product?: string): boolean {
  if (!t) return true;
  if (t.startsAt && at < t.startsAt) return false;
  if (t.endsAt && at > t.endsAt) return false;
  if (product && t.eligibleProducts?.length && !t.eligibleProducts.includes(product)) return false;
  return true;
}

// ------------------------------------------------------------------ balances and payouts

export type CommissionStatus = "pending" | "approved" | "payable" | "paid" | "reversed" | "disputed";

export function balances(rows: { status: CommissionStatus; amount: number }[]) {
  const b = { pending: 0, approved: 0, payable: 0, paid: 0, disputed: 0, reversed: 0 };
  for (const r of rows) b[r.status] += r.amount;
  return b;
}

/** A partner can be paid when the approved balance reaches the threshold and payout details are on file. */
export function payoutEligible(o: { approvedPence: number; thresholdPence: number; active: boolean; hasPayoutDetails: boolean }) {
  if (!o.active) return { ok: false, reason: "Account not active" };
  if (o.approvedPence < o.thresholdPence) return { ok: false, reason: `Approved balance is below the £${(o.thresholdPence / 100).toFixed(o.thresholdPence % 100 ? 2 : 0)} payout threshold` };
  if (!o.hasPayoutDetails) return { ok: false, reason: "Add payout details to receive payments" };
  return { ok: true, reason: "" };
}

/** Next payout preparation date: the payout day of this month if still ahead, else next month's. */
export function nextPayoutDate(now: number, payoutDay: number): number {
  const d = new Date(now);
  const thisMonth = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), payoutDay, 9);
  return thisMonth > now ? thisMonth : Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, payoutDay, 9);
}

// ------------------------------------------------------------------ application risk

const DISPOSABLE = /(mailinator|guerrillamail|10minutemail|tempmail|temp-mail|yopmail|trashmail|sharklasers|getnada|dispostable|throwaway|maildrop|fakeinbox)\./i;
const RISKY_METHODS = /(coupon|voucher|cashback|incentivi[sz]ed|reward site|brand bidding|bid on (the )?brand|ppc on brand|trademark|pop.?under|adware|toolbar|email list (i )?bought|purchased list|bulk email|spam|guarantee)/i;

export interface ApplicationRiskInput {
  email: string;
  website?: string | null;
  channel?: string | null;
  methods?: string | null;
  country?: string | null;
  name: string;
  existingEmail?: boolean;
  recentFromSameIp?: number;
  isExistingLearner?: boolean;
}

/** Proportionate, explainable risk score (0–100) for an affiliate application, with the reasons. */
export function applicationRisk(a: ApplicationRiskInput): { score: number; flags: string[] } {
  const flags: string[] = [];
  let score = 0;
  const add = (n: number, f: string) => { score += n; flags.push(f); };
  const domain = a.email.split("@")[1]?.toLowerCase() ?? "";
  if (DISPOSABLE.test(domain + ".")) add(60, "Disposable email address");
  if (!a.website && !a.channel) add(20, "No website or channel given");
  if (a.website && !/^https?:\/\/[^\s/]+\.[^\s]+/i.test(a.website)) add(15, "Website is not a valid URL");
  if (a.methods && RISKY_METHODS.test(a.methods)) add(45, "Promotional methods include prohibited or high-risk techniques");
  if (/https?:|www\./i.test(a.name)) add(30, "Name contains a URL");
  if (a.existingEmail) add(50, "Email already belongs to an affiliate or partner");
  if ((a.recentFromSameIp ?? 0) >= 3) add(40, "Several applications from the same network today");
  if (a.website) {
    try {
      const host = new URL(a.website).hostname.replace(/^www\./, "");
      if (domain && (host === domain || host.endsWith("." + domain))) score = Math.max(0, score - 10);
    } catch { /* invalid URL already flagged */ }
  }
  if (a.isExistingLearner) score = Math.max(0, score - 5);
  return { score: Math.min(100, score), flags };
}

// ------------------------------------------------------------------ promotional claims

const PROHIBITED_CLAIMS: [RegExp, string][] = [
  [/guaranteed?\s+(a\s+)?(job|employment|role|placement|interview)/i, "Guaranteed employment"],
  [/guaranteed?\s+(income|earnings|salary|pay rise)/i, "Guaranteed income"],
  [/guaranteed?\s+(promotion|career progression)/i, "Guaranteed career progression"],
  [/(accredited|approved|endorsed|recognised|recognized)\s+by\s+(the\s+)?(sra|cilex|law society|bar|government|ofqual|ministry)/i, "External accreditation or endorsement"],
  [/\b(sra|cilex|ofqual)[-\s]+(accredited|approved|regulated)/i, "Regulatory recognition"],
  [/(regulated|official)\s+qualification/i, "Regulated qualification"],
  [/(become|qualify as)\s+a\s+(solicitor|paralegal|chartered legal executive|barrister)/i, "Qualification equivalence"],
  [/equivalent\s+to\s+(a\s+)?(degree|lpc|sqe|cilex|level \d)/i, "Qualification equivalence"],
];

/** Flags promotional copy that makes claims affiliates and partners must not make. */
export function claimIssues(text: string): string[] {
  return [...new Set(PROHIBITED_CLAIMS.filter(([re]) => re.test(text)).map(([, label]) => label))];
}

// ------------------------------------------------------------------ referral destinations

/** Pages a referral link may point to. Anything else falls back to the homepage. */
export const REFERRAL_DESTINATIONS: { path: string; label: string }[] = [
  { path: "/", label: "Academy homepage" },
  { path: "/first-day", label: "Free lesson: Your First Day at a Law Firm" },
  { path: "/qualification", label: "ALA Certification" },
  { path: "/pricing", label: "Pricing and ALA Complete" },
  { path: "/curriculum", label: "Curriculum" },
  { path: "/learning-experience", label: "How you learn" },
  { path: "/membership", label: "Membership and CPD" },
  { path: "/directory", label: "Professional directory" },
  { path: "/register", label: "Create a free account" },
];

export function safeDestination(path: string | null | undefined): string {
  if (!path || typeof path !== "string") return "/";
  const clean = path.split("#")[0].split("?")[0];
  if (!clean.startsWith("/") || clean.startsWith("//")) return "/";
  if (REFERRAL_DESTINATIONS.some((d) => d.path === clean)) return clean;
  if (/^\/partners\/[a-z0-9-]{2,60}$/.test(clean)) return clean;
  if (/^\/curriculum\/[a-z0-9-]{1,40}$/.test(clean)) return clean;
  if (clean === "/insights" || /^\/insights\/[a-z0-9][a-z0-9-]{1,90}$/.test(clean)) return clean;
  return "/";
}

/** Normalises a campaign identifier: lowercase letters, digits and dashes, at most 40 characters. */
export function cleanCampaign(c: unknown): string | null {
  if (typeof c !== "string") return null;
  const v = c.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  return v || null;
}
