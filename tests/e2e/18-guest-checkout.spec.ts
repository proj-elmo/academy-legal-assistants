import { test, expect } from "@playwright/test";
import { adminPage, distinctIp, register } from "./helpers";

/**
 * Guest checkout: pay first, then the browser that paid is signed in. An address that already has an
 * account is asked to sign in instead. A refund sends the customer one confirmation email.
 */
test.describe.configure({ mode: "serial" });
const run = Date.now().toString(36);
const guestEmail = `guest-${run}@example.com`;

test("a guest enrols, pays and lands signed in on their course", async ({ browser }) => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await distinctIp(page);
  await page.goto("/checkout/enrol?product=complete&plan=upfront");
  await expect(page.getByTestId("guest-details")).toBeVisible();
  await page.getByLabel("Full name").fill("Gwen Guest");
  await page.getByLabel("Email address").fill(guestEmail);
  await page.locator('input[name="terms"]').check();
  await page.locator('input[name="digital"]').check();
  await page.locator("button.co-pay").click();
  await page.waitForURL(/\/checkout\/test/);
  await page.getByRole("button", { name: "Pay (test)" }).click();
  await page.waitForURL(/\/checkout\/success/);
  await expect(page.getByRole("heading", { name: "You are enrolled" })).toBeVisible();
  // Signed in: the dashboard opens without a sign-in step.
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/dashboard/);
  // The claim is single-use: a second browser with no claim cannot reach the account.
  const other = await browser.newContext();
  const p2 = await other.newPage();
  await p2.goto("/checkout/success?kind=enrolment");
  await expect(p2).toHaveURL(/\/login/);
  await other.close();
  await ctx.close();
});

test("an address that already has an account is sent a sign-in link instead", async ({ browser }) => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const member = `member-${run}@example.com`;
  await register(page, "Molly Member", member);
  await ctx.clearCookies();
  await distinctIp(page);
  await page.goto("/checkout/enrol?product=certification");
  await page.getByLabel("Full name").fill("Someone Else");
  await page.getByLabel("Email address").fill(member);
  await page.locator('input[name="terms"]').check();
  await page.locator('input[name="digital"]').check();
  await page.locator("button.co-pay").click();
  await expect(page.getByTestId("checkout-signin-sent")).toBeVisible();
  await expect(page).toHaveURL(/\/checkout\/enrol/);
  // The guest who paid earlier cannot be signed in again by anyone typing their address.
  await page.getByLabel("Email address").fill(guestEmail);
  await page.getByLabel("Full name").fill("Impostor");
  await page.locator('input[name="terms"]').check();
  await page.locator('input[name="digital"]').check();
  await page.locator("button.co-pay").click();
  await expect(page.getByTestId("checkout-signin-sent")).toBeVisible();
  await ctx.close();
});

test("a refund emails the customer once", async ({ browser }) => {
  const admin = await adminPage(browser);
  admin.on("dialog", (d) => d.accept());
  await admin.goto(`/admin/payments?q=${encodeURIComponent(guestEmail)}`);
  const row = admin.locator("tr", { hasText: guestEmail }).first();
  await row.getByRole("button", { name: "Refund" }).click();
  await admin.goto(`/dev/outbox?to=${encodeURIComponent(guestEmail)}`);
  await expect(admin.locator('article[data-template="payment-refunded"]')).toHaveCount(1);
  await expect(admin.locator('article[data-template="payment-refunded"]')).toContainText("Your refund has been issued");
  const count = await admin.locator('article[data-template="payment-refunded"]').count();
  expect(count).toBe(1);
});
