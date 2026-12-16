import { describe, expect, it } from "vitest";
import { instalmentSchedule } from "~/lib/engine/pricing";
import { enrolmentCheckoutParams, quoteEnrolment, scheduleDates, applyDiscount } from "~/lib/server/payments";
import { DEFAULT_SETTINGS } from "~/lib/server/settings";

const pricing = DEFAULT_SETTINGS.pricing;
const user = { id: "u_1", email: "buyer@example.com", stripe_customer_id: null };
const urls = { successUrl: "https://example.com/ok", cancelUrl: "https://example.com/cancel" };

describe("instalment schedule", () => {
  it("splits £179 into three payments with the odd pence first", () => {
    expect(instalmentSchedule(17900, 3)).toEqual([5968, 5966, 5966]);
  });
  it("always sums exactly to the total", () => {
    for (const total of [1, 99, 100, 14900, 17900, 17901, 99999]) {
      for (let n = 1; n <= 12; n++) {
        const s = instalmentSchedule(total, n);
        expect(s).toHaveLength(n);
        expect(s.reduce((a, b) => a + b, 0)).toBe(total);
        expect(Math.max(...s) - Math.min(...s)).toBeLessThan(n);
        expect(s.every((x, i) => i === 0 || x === s[1])).toBe(true);
      }
    }
  });
  it("treats a count below one as a single payment", () => {
    expect(instalmentSchedule(17900, 0)).toEqual([17900]);
  });
  it("dates instalments monthly from the start", () => {
    const start = Date.UTC(2026, 0, 15);
    const d = scheduleDates(start, 3);
    expect(d.map((t) => new Date(t).getUTCMonth())).toEqual([0, 1, 2]);
  });
});

describe("enrolment quotes", () => {
  it("prices both products from settings", () => {
    expect(quoteEnrolment(pricing, "certification", "upfront")).toMatchObject({ total: 14900, schedule: [14900], includedMonths: 0, plan: "upfront" });
    expect(quoteEnrolment(pricing, "complete", "upfront")).toMatchObject({ total: 17900, schedule: [17900], includedMonths: 12 });
    expect(quoteEnrolment(pricing, "complete", "instalments")).toMatchObject({ total: 17900, schedule: [5968, 5966, 5966], plan: "instalments" });
  });
  it("never offers instalments for certification or when disabled", () => {
    expect(quoteEnrolment(pricing, "certification", "instalments").plan).toBe("upfront");
    expect(quoteEnrolment({ ...pricing, completeInstalments: 1 }, "complete", "instalments").plan).toBe("upfront");
  });
  it("applies discounts before splitting", () => {
    const q = quoteEnrolment(pricing, "complete", "instalments", { percent_off: 10, amount_off_pence: null });
    expect(q.total).toBe(applyDiscount(17900, { percent_off: 10, amount_off_pence: null }));
    expect(q.schedule.reduce((a, b) => a + b, 0)).toBe(q.total);
  });
  it("follows changed settings", () => {
    const q = quoteEnrolment({ ...pricing, completePence: 20000, completeInstalments: 4 }, "complete", "instalments");
    expect(q.schedule).toEqual([5000, 5000, 5000, 5000]);
  });
});

describe("Stripe Checkout parameters", () => {
  it("upfront purchases use payment mode with product metadata", () => {
    const p = enrolmentCheckoutParams({ quote: quoteEnrolment(pricing, "complete", "upfront"), currency: "gbp", user, attemptId: "chk_1", discountCode: null, ...urls });
    expect(p.mode).toBe("payment");
    expect(p["line_items[0][price_data][unit_amount]"]).toBe(17900);
    expect(p["line_items[0][price_data][recurring][interval]"]).toBeUndefined();
    expect(p["metadata[product]"]).toBe("complete");
    expect(p["metadata[plan]"]).toBe("upfront");
    expect(p["metadata[kind]"]).toBe("enrolment");
    expect(p["metadata[attempt_id]"]).toBe("chk_1");
    expect(p.customer_email).toBe("buyer@example.com");
    expect(p.customer_creation).toBe("always");
    expect(p["line_items[1][price_data][unit_amount]"]).toBeUndefined();
  });
  it("certification upfront carries its own price", () => {
    const p = enrolmentCheckoutParams({ quote: quoteEnrolment(pricing, "certification", "upfront"), currency: "gbp", user: { ...user, stripe_customer_id: "cus_1" }, attemptId: "chk_2", discountCode: "SAVE", ...urls });
    expect(p["line_items[0][price_data][unit_amount]"]).toBe(14900);
    expect(p["metadata[product]"]).toBe("certification");
    expect(p["metadata[discount_code]"]).toBe("SAVE");
    expect(p.customer).toBe("cus_1");
    expect(p.customer_email).toBeUndefined();
  });
  it("instalments use subscription mode, a monthly base price and a one-time remainder so totals are exact", () => {
    const q = quoteEnrolment(pricing, "complete", "instalments");
    const p = enrolmentCheckoutParams({ quote: q, currency: "gbp", user, attemptId: "chk_3", discountCode: null, ...urls });
    expect(p.mode).toBe("subscription");
    expect(p["line_items[0][price_data][recurring][interval]"]).toBe("month");
    expect(p["line_items[0][price_data][unit_amount]"]).toBe(5966);
    expect(p["line_items[1][price_data][unit_amount]"]).toBe(2);
    expect(p["line_items[1][price_data][recurring][interval]"]).toBeUndefined();
    // First invoice = base + remainder; later invoices = base. Together they equal the total.
    const first = Number(p["line_items[0][price_data][unit_amount]"]) + Number(p["line_items[1][price_data][unit_amount]"]);
    expect(first + 2 * Number(p["line_items[0][price_data][unit_amount]"])).toBe(17900);
    expect(p["subscription_data[metadata][kind]"]).toBe("instalments");
    expect(p["subscription_data[metadata][instalments]"]).toBe(3);
    expect(p["subscription_data[metadata][total]"]).toBe(17900);
    expect(p["metadata[plan]"]).toBe("instalments");
    expect(p.customer_creation).toBeUndefined(); // not valid in subscription mode
  });
  it("omits the remainder line when the total divides evenly", () => {
    const q = quoteEnrolment({ ...pricing, completePence: 18000 }, "complete", "instalments");
    const p = enrolmentCheckoutParams({ quote: q, currency: "gbp", user, attemptId: "chk_4", discountCode: null, ...urls });
    expect(p["line_items[0][price_data][unit_amount]"]).toBe(6000);
    expect(p["line_items[1][price_data][unit_amount]"]).toBeUndefined();
  });
});
