/**
 * Public affiliate programme: the /affiliates page shows rates and prices from settings, the earnings
 * calculator responds to its controls, and a self-service application is verified by email and lands
 * on an active affiliate account.
 */
import { test, expect, type Page } from "@playwright/test";
import { distinctIp, uniqueEmail } from "./helpers";

test.describe.configure({ mode: "serial" });

const gbp = (pence: number) => new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(pence / 100);

/** The newest verification link emailed to an address (dev only). Falls back to the dev outbox for the affiliate template. */
async function verificationLink(page: Page, email: string): Promise<string> {
  const r = await page.request.get(`/api/dev/last-link?to=${encodeURIComponent(email)}`);
  const { url } = (await r.json()) as { url: string | null };
  if (url) return url;
  const html = await (await page.request.get(`/dev/outbox?to=${encodeURIComponent(email)}`)).text();
  const m = html.match(/https?:\/\/\S+?\/auth\/verify\?token=[\w%-]+/);
  expect(m, "verification email in the dev outbox").toBeTruthy();
  return m![0];
}

test("the affiliate page shows programme terms and prices from settings", async ({ page }) => {
  await distinctIp(page);
  await page.goto("/affiliates");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Help develop the next generation of legal professionals");
  await expect(page.locator("main, body").first()).toContainText("ALA affiliate programme", { ignoreCase: true });

  // Read the live settings through the page's own data (the calculator is configured from settings).
  const cfg = JSON.parse((await page.locator("[data-af-calc]").getAttribute("data-config")) ?? "{}") as {
    certificationPence: number; completePence: number; completeInstalments: number; vatRatePercent: number; tiers: { percent: number }[];
  };
  expect(cfg.certificationPence).toBeGreaterThan(0);
  await expect(page.getByTestId("af-price-cert")).toHaveText(gbp(cfg.certificationPence));
  await expect(page.getByTestId("af-price-complete")).toHaveText(gbp(cfg.completePence));
  const standard = await page.getByTestId("af-standard").textContent();
  expect(cfg.tiers.map((t) => `${t.percent}%`)).toContain(standard?.trim());
  await expect(page.getByTestId("af-keys")).toContainText(/\d+ days/);
  await expect(page.getByTestId("af-keys")).toContainText("Monthly");
  await expect(page.getByTestId("af-renewal")).toContainText(/renewal/i);
  await expect(page.getByText("Illustrative — not a guarantee of earnings")).toBeVisible();
  await expect(page.getByRole("link", { name: "Become an ALA affiliate" }).first()).toHaveAttribute("href", "/affiliates/apply");

  // Calculator: more visitors means more commission; the figures follow the inputs.
  const monthly = page.getByTestId("calc-monthly");
  const before = await monthly.textContent();
  const visitors = page.getByLabel("Visitors you refer each month");
  await visitors.focus();
  for (let i = 0; i < 6; i++) await page.keyboard.press("ArrowRight");
  await expect(monthly).not.toHaveText(before ?? "");
  const n = (s: string | null) => Number((s ?? "").replace(/[^\d.]/g, ""));
  expect(n(await monthly.textContent())).toBeGreaterThan(n(before));
  // Annual is twelve times monthly (both rounded to whole pounds).
  const m = n(await monthly.textContent());
  expect(Math.abs(n(await page.getByTestId("calc-annual").textContent()) - m * 12)).toBeLessThanOrEqual(12);
  // A higher tier raises the estimate.
  const mid = await monthly.textContent();
  await page.locator('input[name="rate"]').last().check();
  await expect(monthly).not.toHaveText(mid ?? "");

  await page.goto("/affiliates/terms");
  await expect(page.getByTestId("draft-notice")).toContainText("Draft — subject to legal review");
  await page.goto("/affiliates/guidelines");
  await expect(page.getByTestId("claim-categories")).toContainText("Guaranteed employment");
});

test("apply, confirm the email link and land on an active affiliate account", async ({ page }) => {
  const email = uniqueEmail("affiliate");
  await distinctIp(page);
  await page.goto("/affiliates/apply");

  // Inline validation before anything is sent.
  await page.getByRole("button", { name: /Submit application/ }).click();
  await expect(page.locator('[data-err="name"]')).toHaveText(/full name/);
  await expect(page.getByLabel("Full name")).toHaveAttribute("aria-invalid", "true");

  await page.getByLabel("Full name").fill("Avery Quinn");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Country of residence").selectOption("United Kingdom");
  await page.getByLabel(/^Website/).fill("https://averyquinn-careers.example.com");
  await page.getByLabel("Audience type").selectOption("Legal careers content");
  await page.getByLabel(/How do you intend to promote/).fill("Careers articles and a monthly newsletter for aspiring legal assistants, with clear affiliate disclosure.");
  await page.getByLabel(/I accept the affiliate programme terms/).check();
  await expect(page.getByLabel(/Optional: email me programme news/)).not.toBeChecked();
  await page.getByRole("button", { name: /Submit application/ }).click();
  await expect(page.getByTestId("check-email")).toBeVisible();
  await expect(page.getByTestId("check-email")).toContainText(email);

  const url = await verificationLink(page, email);
  await page.goto(new URL(url).pathname + new URL(url).search);
  await page.getByTestId("confirm-signin").click();
  await page.waitForURL(/\/affiliate\/activate/);
  const status = page.getByTestId("affiliate-status");
  await expect(status).toHaveAttribute("data-status", "active");
  await expect(status).toContainText("Your affiliate account is active");
  await expect(page.getByRole("link", { name: /Go to your affiliate dashboard/ })).toHaveAttribute("href", "/affiliate");

  // Reloading the used link still shows the account's state rather than an error.
  await page.reload();
  await expect(page.getByTestId("affiliate-status")).toHaveAttribute("data-status", "active");

  // A signed-in affiliate visiting the form is told they already have an account.
  await page.goto("/affiliates/apply");
  await expect(page.getByTestId("already-affiliate")).toBeVisible();
});

test("the API rejects cross-origin and invalid applications", async ({ page }) => {
  await distinctIp(page);
  await page.goto("/affiliates");
  const origin = new URL(page.url()).origin;
  const cross = await page.request.post("/api/affiliate/apply", { data: { name: "X" }, headers: { origin: "https://evil.example" } });
  expect(cross.status()).toBe(403);
  const invalid = await page.request.post("/api/affiliate/apply", { data: { name: "A" }, headers: { origin } });
  expect(invalid.status()).toBe(422);
  const body = await invalid.json();
  expect(body.errors).toHaveProperty("email");
  expect(body.errors).toHaveProperty("acceptTerms");
});
