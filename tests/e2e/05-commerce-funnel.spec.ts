/**
 * Commerce and conversion funnel (mock payments): ALA Complete in interest-free instalments,
 * arrears blocking the exam, completion stopping further charges, ALA Certification upfront,
 * the pricing page reflecting settings, the membership included with Complete starting on
 * certification (and continuing membership set up to follow it), and the admin acquisition funnel.
 */
import { test, expect, type Page, type BrowserContext } from "@playwright/test";
import { register, uniqueEmail, adminPage } from "./helpers";

test.describe.configure({ mode: "serial" });

const base = "http://localhost:" + (process.env.E2E_PORT ?? 4321);
const buyer = { name: "Instalment Buyer", email: uniqueEmail("complete") };
let ctx: BrowserContext;
let page: Page;

test.beforeAll(async ({ browser }) => {
  ctx = await browser.newContext({ baseURL: base });
  page = await ctx.newPage();
});
test.afterAll(async () => ctx?.close());

async function instalment(p: Page, outcome: "pay" | "fail") {
  const r = await p.request.post(`/api/dev/instalment?outcome=${outcome}`, { data: {}, headers: { origin: base } });
  expect(r.ok()).toBeTruthy();
  return r.json() as Promise<{ ok: boolean; done: boolean; paid: number; of: number; arrears?: boolean }>;
}

test("buy ALA Complete in three interest-free instalments (mock)", async () => {
  await register(page, buyer.name, buyer.email);
  await page.goto("/checkout/enrol?product=complete&plan=instalments");
  const summary = page.getByTestId("order-summary");
  await expect(summary).toContainText("ALA Complete");
  await expect(page.getByTestId("order-total")).toHaveText("£59.68");
  await expect(page.locator("main")).toContainText(/No interest and no fees/);
  await page.locator('input[name="terms"]').check();
  await page.locator('input[name="digital"]').check();
  // The instalment acknowledgement is required.
  await page.locator('button[value="pay"]').click();
  await expect(page.getByRole("alert")).toContainText(/instalment schedule/);
  await page.locator('input[name="instalment_ack"]').check();
  await page.locator('input[name="terms"]').check();
  await page.locator('input[name="digital"]').check();
  await page.locator('button[value="pay"]').click();
  await page.waitForURL(/\/checkout\/test/);
  await expect(page.getByTestId("mock-due")).toHaveText("£59.68");
  await page.getByRole("button", { name: "Pay (test)" }).click();
  await page.waitForURL(/\/checkout\/success/);
  await expect(page.getByTestId("enrolled-product")).toContainText("ALA Complete");
  await expect(page.getByTestId("enrolled-product")).toContainText("1 of 3 paid");
});

test("a failed instalment blocks the exam until paid; the final instalment ends the plan", async () => {
  let r = await instalment(page, "fail");
  expect(r.arrears).toBe(true);
  await page.goto("/exam");
  await expect(page.locator("main")).toContainText(/instalment payments up to date/);
  await page.goto("/membership/manage");
  await expect(page.getByTestId("instalment-plan")).toContainText(/Payment overdue/);

  r = await instalment(page, "pay");
  expect(r).toMatchObject({ paid: 2, of: 3, done: false, arrears: false });
  await page.goto("/exam");
  await expect(page.locator("main")).not.toContainText(/instalment payments up to date/);

  r = await instalment(page, "pay");
  expect(r).toMatchObject({ paid: 3, of: 3, done: true });
  // Nothing further is charged once the plan is complete.
  r = await instalment(page, "pay");
  expect(r).toMatchObject({ paid: 3, of: 3, done: true });
  await page.goto("/membership/manage");
  await expect(page.getByTestId("instalment-plan")).toContainText(/Paid in full/);
  await expect(page.getByTestId("instalment-plan")).toContainText(/Nothing further will be charged/);
  const outbox = await page.request.get(`/dev/outbox`);
  if (outbox.ok()) expect(await outbox.text()).toMatch(/instalment plan is complete|Final instalment received/i);
});

test("certifying an ALA Complete buyer starts the included membership; continuing membership can follow it", async () => {
  await page.goto("/membership/manage");
  await expect(page.getByTestId("included-pending")).toBeVisible();
  const r = await page.request.post("/api/dev/certify", { data: {}, headers: { origin: base } });
  expect((await r.json()).ok).toBe(true);
  await page.goto("/membership/manage");
  const inc = page.getByTestId("included-membership");
  await expect(inc).toContainText("Included with ALA Complete until");
  const year = new Date().getFullYear() + 1;
  await expect(page.getByTestId("included-until")).toContainText(String(year));

  await page.getByRole("button", { name: "Continue monthly" }).click();
  await page.waitForURL(/\/checkout\/test/);
  await expect(page.getByTestId("mock-due")).toHaveText("£0.00");
  await page.getByRole("button", { name: "Pay (test)" }).click();
  await page.waitForURL(/\/checkout\/success|\/membership/);
  await page.goto("/membership/manage");
  await expect(page.getByTestId("continuing")).toContainText(/starts on/);
});

test("buy ALA Certification upfront (mock)", async ({ browser }) => {
  const c = await browser.newContext({ baseURL: base });
  const p = await c.newPage();
  await register(p, "Upfront Buyer", uniqueEmail("cert"));
  await p.goto("/checkout/enrol?product=certification&plan=upfront");
  await expect(p.getByTestId("order-total")).toHaveText("£149.00");
  await expect(p.locator("[data-plan-group]")).toBeHidden();
  await p.locator('input[name="terms"]').check();
  await p.locator('input[name="digital"]').check();
  await p.locator('button[value="pay"]').click();
  await p.waitForURL(/\/checkout\/test/);
  await p.getByRole("button", { name: "Pay (test)" }).click();
  await p.waitForURL(/\/checkout\/success/);
  await expect(p.getByTestId("enrolled-product")).toContainText("ALA Certification");
  await expect(p.getByTestId("enrolled-product")).toContainText("paid in full");
  await p.goto("/membership/manage");
  await expect(p.getByTestId("instalment-plan")).toHaveCount(0);
  await c.close();
});

test("pricing shows settings prices, the recommended package and the instalment toggle", async ({ browser }) => {
  const admin = await adminPage(browser);
  await admin.goto("/admin/settings");
  await admin.locator("#pricing-completePence").fill("199.00");
  await admin.locator("#pricing").getByRole("button", { name: "Save pricing" }).click();
  await expect(admin.locator("body")).toContainText(/Pricing saved/);
  await admin.goto("/pricing");
  await expect(admin.getByTestId("price-complete")).toContainText("£199.00");
  await expect(admin.getByTestId("price-certification")).toContainText("£149.00");
  await expect(admin.getByTestId("tier-complete").getByTestId("recommended-badge")).toHaveText("Recommended");
  await expect(admin.locator("#main a[href='/first-day']").first()).toBeVisible();
  await admin.getByTestId("tier-complete").getByText("3 monthly instalments").click();
  await expect(admin.getByTestId("cta-complete")).toHaveAttribute("href", /plan=instalments/);
  await expect(admin.getByTestId("tier-complete")).toContainText("£66.34"); // 199.00 → 66.34 + 66.33 + 66.33
  await admin.goto("/admin/settings");
  admin.once("dialog", (d) => d.accept());
  await admin.locator("#pricing").getByRole("button", { name: "Reset to defaults" }).click();
  await admin.waitForLoadState("networkidle");
  await admin.goto("/pricing");
  await expect(admin.getByTestId("price-complete")).toContainText("£179.00");
  await admin.context().close();
});

test("admin analytics shows the acquisition funnel with non-zero steps", async ({ browser }) => {
  const admin = await adminPage(browser);
  await admin.goto("/admin/analytics");
  const f = admin.getByTestId("acquisition-funnel");
  await expect(f).toBeVisible();
  for (const step of ["register", "checkout_start", "purchase"]) {
    const n = Number((await admin.getByTestId(`step-${step}`).innerText()).replace(/\D/g, ""));
    expect(n, step).toBeGreaterThan(0);
  }
  expect(Number((await admin.getByTestId("bought-instalments").innerText()).replace(/\D/g, ""))).toBeGreaterThan(0);
  await expect(f).toContainText("Revenue per visitor");
  await expect(f).toContainText("ALA Complete");
  await admin.context().close();
});

test("refunding an instalment enrolment refunds every instalment paid", async ({ browser }) => {
  const admin = await adminPage(browser);
  await admin.goto(`/admin/payments?q=${encodeURIComponent(buyer.email)}`);
  await expect(admin.locator("main table")).toContainText("instalment");
  admin.once("dialog", (d) => d.accept());
  await admin.getByRole("button", { name: "Refund" }).first().click();
  await expect(admin.locator("body")).toContainText(/Refund issued/);
  await admin.goto(`/admin/payments?q=${encodeURIComponent(buyer.email)}`);
  await expect(admin.getByRole("button", { name: "Refund" })).toHaveCount(0);
  await admin.context().close();
  await page.goto("/checkout/enrol");
  await expect(page.locator("main")).not.toContainText("You are already enrolled");
});
