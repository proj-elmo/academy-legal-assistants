import { describe, expect, it } from "vitest";
import {
  DAY_MS, applicationRisk, balances, chooseAttribution, claimIssues, cleanCampaign, commissionFor, netOfVat, nextPayoutDate,
  payoutEligible, rateBps, refundReversal, safeDestination, termsActive, tierFor, type ProgrammeDefaults,
} from "~/lib/engine/commission";

const D: ProgrammeDefaults = {
  standardPercent: 25, maxPercent: 35,
  tiers: [
    { id: "standard", name: "Standard", percent: 25, minMonthlyEnrolments: 0 },
    { id: "silver", name: "Enhanced", percent: 30, minMonthlyEnrolments: 10 },
    { id: "gold", name: "Premier", percent: 35, minMonthlyEnrolments: 25 },
  ],
  attributionDays: 90, payoutThresholdPence: 5000, holdDays: 30, renewalPercent: 0, membershipPercent: 0, vatRatePercent: 20,
};
const aff = { kind: "affiliate" as const };

describe("net revenue and commission", () => {
  it("removes VAT from VAT-inclusive prices", () => {
    expect(netOfVat(14900, 20)).toBe(12417);
    expect(netOfVat(17900, 20)).toBe(14917);
    expect(netOfVat(14900, 0)).toBe(14900);
  });

  it("pays 25% of net on ALA Certification by default", () => {
    const bps = rateBps(D, aff, { kind: "enrolment", product: "certification" });
    expect(bps).toBe(2500);
    expect(commissionFor({ grossPence: 14900, vatRatePercent: 20, rateBps: bps, firstPayment: true })).toEqual({ net: 12417, amount: 3104 });
  });

  it("accrues instalments proportionately: the three payments sum to the upfront commission (±1p rounding)", () => {
    const parts = [5968, 5966, 5966].map((g) => commissionFor({ grossPence: g, vatRatePercent: 20, rateBps: 2500, firstPayment: false }).amount);
    const upfront = commissionFor({ grossPence: 17900, vatRatePercent: 20, rateBps: 2500, firstPayment: true }).amount;
    expect(Math.abs(parts.reduce((a, b) => a + b, 0) - upfront)).toBeLessThanOrEqual(1);
    expect(parts[0]).toBe(1243);
  });

  it("commission follows the amount actually collected, so discounts reduce it", () => {
    const full = commissionFor({ grossPence: 14900, vatRatePercent: 20, rateBps: 2500, firstPayment: true }).amount;
    const discounted = commissionFor({ grossPence: 13410, vatRatePercent: 20, rateBps: 2500, firstPayment: true }).amount;
    expect(discounted).toBeLessThan(full);
  });

  it("pays a fixed referral fee only on the first payment", () => {
    expect(commissionFor({ grossPence: 5968, vatRatePercent: 20, rateBps: 0, fixedFeePence: 1000, firstPayment: true }).amount).toBe(1000);
    expect(commissionFor({ grossPence: 5966, vatRatePercent: 20, rateBps: 0, fixedFeePence: 1000, firstPayment: false }).amount).toBe(0);
  });
});

describe("rates and tiers", () => {
  it("moves affiliates up tiers by trailing enrolments, never above the maximum", () => {
    expect(tierFor(D, 0).id).toBe("standard");
    expect(tierFor(D, 10).id).toBe("silver");
    expect(tierFor(D, 40).id).toBe("gold");
    expect(rateBps(D, aff, { kind: "enrolment", product: "complete", enrolments30d: 12 })).toBe(3000);
  });

  it("an assigned tier applies when it is higher than the earned one", () => {
    expect(tierFor(D, 0, "gold").id).toBe("gold");
    expect(tierFor(D, 30, "silver").id).toBe("gold");
  });

  it("clamps individual overrides to the programme maximum", () => {
    expect(rateBps(D, { kind: "affiliate", commissionBps: 5000 }, { kind: "enrolment", product: "certification" })).toBe(3500);
    expect(rateBps(D, { kind: "affiliate", commissionBps: 2000 }, { kind: "enrolment", product: "certification" })).toBe(2000);
  });

  it("pays nothing on renewals or membership by default", () => {
    expect(rateBps(D, aff, { kind: "membership-renewal", product: "membership" })).toBe(0);
    expect(rateBps(D, aff, { kind: "membership-first", product: "membership" })).toBe(0);
  });

  it("organisation terms: product-specific beats volume tiers beats flat percent", () => {
    const org = { kind: "organisation" as const, terms: { percent: 15, volumeTiers: [{ minMonthlyEnrolments: 20, percent: 20 }], productPercent: { complete: 22 } } };
    expect(rateBps(D, org, { kind: "enrolment", product: "complete" })).toBe(2200);
    expect(rateBps(D, org, { kind: "enrolment", product: "certification", enrolments30d: 5 })).toBe(1500);
    expect(rateBps(D, org, { kind: "enrolment", product: "certification", enrolments30d: 25 })).toBe(2000);
    expect(rateBps(D, { kind: "organisation", terms: { renewalPercent: 10 } }, { kind: "membership-renewal", product: "membership" })).toBe(1000);
  });

  it("terms apply only within their dates and products", () => {
    const t = { startsAt: 1000, endsAt: 2000, eligibleProducts: ["complete"] };
    expect(termsActive(t, 500, "complete")).toBe(false);
    expect(termsActive(t, 1500, "complete")).toBe(true);
    expect(termsActive(t, 1500, "certification")).toBe(false);
    expect(termsActive(t, 2500, "complete")).toBe(false);
  });
});

describe("refunds and chargebacks", () => {
  it("a full refund reverses the whole commission once", () => {
    expect(refundReversal({ paymentPence: 14900, refundedTotalPence: 14900, accruedPence: 3104, alreadyReversedPence: 0 })).toBe(-3104);
    expect(refundReversal({ paymentPence: 14900, refundedTotalPence: 14900, accruedPence: 3104, alreadyReversedPence: -3104 })).toBe(0);
  });

  it("partial refunds reverse proportionately and cumulatively", () => {
    const first = refundReversal({ paymentPence: 14900, refundedTotalPence: 7450, accruedPence: 3104, alreadyReversedPence: 0 });
    expect(first).toBe(-1552);
    expect(refundReversal({ paymentPence: 14900, refundedTotalPence: 14900, accruedPence: 3104, alreadyReversedPence: first })).toBe(-1552);
  });
});

describe("attribution", () => {
  const now = 100 * DAY_MS;
  const t = (partnerId: string, daysAgo: number) => ({ partnerId, at: now - daysAgo * DAY_MS, source: "link" as const });

  it("last eligible referral wins by default", () => {
    expect(chooseAttribution([t("a", 30), t("b", 5)], { now, windowDays: 90, model: "last", codeTakesPrecedence: true })?.partnerId).toBe("b");
  });

  it("first-touch is available as a configuration", () => {
    expect(chooseAttribution([t("a", 30), t("b", 5)], { now, windowDays: 90, model: "first", codeTakesPrecedence: true })?.partnerId).toBe("a");
  });

  it("referrals outside the window are ignored", () => {
    expect(chooseAttribution([t("a", 91)], { now, windowDays: 90, model: "last", codeTakesPrecedence: true })).toBeNull();
  });

  it("a partner's promotional code takes precedence when configured", () => {
    const codeTouch = { partnerId: "c", at: now, source: "code" as const };
    expect(chooseAttribution([t("a", 1)], { now, windowDays: 90, model: "last", codeTakesPrecedence: true, codeTouch })?.partnerId).toBe("c");
    expect(chooseAttribution([t("a", 1)], { now, windowDays: 90, model: "first", codeTakesPrecedence: false, codeTouch })?.partnerId).toBe("a");
  });
});

describe("balances and payouts", () => {
  it("sums by status, with negative adjustments netting", () => {
    const b = balances([{ status: "pending", amount: 3104 }, { status: "approved", amount: 5000 }, { status: "approved", amount: -1000 }, { status: "paid", amount: 2000 }]);
    expect(b).toMatchObject({ pending: 3104, approved: 4000, paid: 2000 });
  });

  it("payout needs the threshold, an active account and payout details", () => {
    expect(payoutEligible({ approvedPence: 4999, thresholdPence: 5000, active: true, hasPayoutDetails: true }).ok).toBe(false);
    expect(payoutEligible({ approvedPence: 5000, thresholdPence: 5000, active: true, hasPayoutDetails: false }).ok).toBe(false);
    expect(payoutEligible({ approvedPence: 5000, thresholdPence: 5000, active: false, hasPayoutDetails: true }).ok).toBe(false);
    expect(payoutEligible({ approvedPence: 5000, thresholdPence: 5000, active: true, hasPayoutDetails: true }).ok).toBe(true);
  });

  it("next payout is this month's payout day if still ahead, else next month's", () => {
    expect(new Date(nextPayoutDate(Date.UTC(2027, 0, 3), 5)).toISOString().slice(0, 10)).toBe("2027-01-05");
    expect(new Date(nextPayoutDate(Date.UTC(2027, 0, 6), 5)).toISOString().slice(0, 10)).toBe("2027-02-05");
  });
});

describe("risk and compliance", () => {
  it("scores clear applications low and explains high scores", () => {
    expect(applicationRisk({ email: "jo@legalcareers.example", website: "https://legalcareers.example", methods: "Newsletter articles and a careers blog", name: "Jo Smith" }).score).toBeLessThan(40);
    const r = applicationRisk({ email: "x@mailinator.com", methods: "coupon sites and brand bidding", name: "www.cheap.example" });
    expect(r.score).toBeGreaterThanOrEqual(40);
    expect(r.flags.length).toBeGreaterThan(1);
  });

  it("flags prohibited promotional claims", () => {
    expect(claimIssues("Get guaranteed employment after this SRA-accredited course")).toEqual(expect.arrayContaining(["Guaranteed employment", "Regulatory recognition"]));
    expect(claimIssues("Become a solicitor with ALA")).toContain("Qualification equivalence");
    expect(claimIssues("A practical, private professional credential for legal assistants")).toEqual([]);
  });

  it("referral destinations are restricted to known pages", () => {
    expect(safeDestination("/first-day")).toBe("/first-day");
    expect(safeDestination("https://evil.example")).toBe("/");
    expect(safeDestination("//evil.example")).toBe("/");
    expect(safeDestination("/admin")).toBe("/");
    expect(safeDestination("/partners/example-org")).toBe("/partners/example-org");
    expect(cleanCampaign("Spring Newsletter 2027!")).toBe("spring-newsletter-2027");
  });
});
