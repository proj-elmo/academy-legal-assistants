/**
 * Integrity under concurrency and repeated payment: one exam paper per learner at a time, and a
 * second enrolment payment is refunded rather than double-charging or changing the enrolment.
 */
import { test, expect } from "@playwright/test";
import { register, uniqueEmail, distinctIp, adminPage } from "./helpers";

test("parallel exam starts converge on one paper", async ({ page }) => {
  await distinctIp(page);
  await register(page, "Riley Parallel", uniqueEmail("race"));
  const origin = new URL(page.url()).origin;
  await page.request.post("/api/dev/unlock?assessments=all&sims=cert", { headers: { origin } });
  const starts = await Promise.all(
    Array.from({ length: 4 }, () => page.request.post("/api/assessment/start", { data: { kind: "exam", honour: true }, headers: { origin, accept: "application/json" } })),
  );
  const ids = await Promise.all(starts.map(async (r) => (await r.json()).id));
  expect(ids.every(Boolean)).toBeTruthy();
  expect(new Set(ids).size).toBe(1);
});

test("a second paid enrolment checkout is refunded and leaves the enrolment unchanged", async ({ page, browser }) => {
  await distinctIp(page);
  const email = uniqueEmail("dupe");
  await register(page, "Jordan Twice", email);
  const tokens: string[] = [];
  for (const product of ["certification", "complete"]) {
    await page.goto(`/checkout/enrol?product=${product}&plan=upfront`);
    await page.locator('input[name="terms"]').check();
    await page.locator('input[name="digital"]').check();
    await page.locator('button[value="pay"]').click();
    await page.waitForURL(/\/checkout\/test/);
    tokens.push(page.url());
  }
  for (const url of tokens) {
    await page.goto(url);
    await page.getByRole("button", { name: "Pay (test)" }).click();
    await page.waitForURL(/\/checkout\/success|\/dashboard|\/learn/);
  }
  const admin = await adminPage(browser);
  await admin.goto(`/admin/payments?q=${encodeURIComponent(email)}`);
  const rows = admin.locator("tr", { hasText: email });
  await expect(rows.filter({ hasText: "duplicate" }).filter({ hasText: "refunded" })).toHaveCount(1);
  await expect(rows.filter({ hasText: "enrolment" }).filter({ hasText: "paid" })).toHaveCount(1);
  // The enrolment kept the product of the first payment.
  await page.goto("/checkout/enrol?product=complete");
  await expect(page.getByText(/already enrolled/i).first()).toBeVisible();
});
