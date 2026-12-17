import { test, expect, request as pwRequest } from "@playwright/test";
import { adminPage, post } from "./helpers";

/**
 * Affiliates and partnerships administration: overview, affiliate approval, promotional codes,
 * organisations and commercial terms, co-branded pages, the payout batch lifecycle and the reports API.
 * Uses /api/dev/partners-seed for a pending application and an affiliate with approved commission.
 */
test.describe.configure({ mode: "serial" });

test("admin runs the partner programme end to end", async ({ browser }) => {
  const page = await adminPage(browser);
  page.on("dialog", (d) => d.accept());
  const seed = await (await post(page, "/api/dev/partners-seed", {})).json();
  expect(seed.ok).toBe(true);

  // Overview
  await page.goto("/admin/partners");
  await expect(page.getByRole("heading", { name: "Affiliates and partnerships" })).toBeVisible();
  await expect(page.getByTestId("partner-kpis")).toContainText("Affiliates");
  await expect(page.getByTestId("gross-referred")).toContainText("£");

  // Approve the pending application
  await page.goto(`/admin/partners/affiliates/${seed.pendingAffiliate.id}`);
  await expect(page.getByTestId("partner-status")).toHaveText("pending");
  await expect(page.getByTestId("risk-score")).toHaveText("45");
  await page.getByTestId("status-active").click();
  await expect(page.getByTestId("partner-status")).toHaveText("active");
  await expect(page.locator(".ad-flash")).toContainText("now active");

  // Issue a code tied to the active affiliate
  const aff = seed.activeAffiliate;
  await page.goto(`/admin/partners/affiliates/${aff.id}`);
  await expect(page.getByTestId("balance-approved")).not.toHaveText("£0.00");
  const form = page.getByTestId("issue-code-form");
  await form.getByLabel("Product").selectOption("all");
  await form.getByRole("button", { name: "Issue code" }).click();
  await expect(page.locator(".ad-flash")).toContainText("issued");
  await expect(page.getByTestId("partner-codes")).toContainText(aff.code);
  await expect(page.getByTestId("partner-codes")).toContainText("all");

  // A code outside the allowed percentages needs an explicit override
  await form.getByLabel("Percent off").fill("40");
  await form.getByRole("button", { name: "Issue code" }).click();
  await expect(page.locator(".ad-flash")).toContainText("allowed code percentages");

  // Create an organisation and edit its terms
  const orgName = `Test Legal Society ${Date.now().toString(36)}`;
  await page.goto("/admin/partners/organisations");
  const of = page.getByTestId("create-org-form");
  await of.getByLabel("Organisation name").fill(orgName);
  await of.getByLabel("Administrator's name").fill("Pat Partner");
  await of.getByLabel("Administrator's email").fill(`pat.${Date.now()}@example.com`);
  await of.getByRole("button", { name: "Create and invite" }).click();
  await expect(page.getByRole("heading", { level: 1, name: orgName })).toBeVisible();
  await expect(page.getByTestId("partner-status")).toHaveText("pending");
  const terms = page.getByTestId("terms-form");
  await terms.getByLabel("Commission (%)").fill("20");
  await terms.getByLabel("ALA Complete (%)").fill("22.5");
  await terms.getByLabel("Tier 1 enrolments").fill("10");
  await terms.getByLabel("Tier 1 percent").fill("25");
  await terms.getByLabel("Holding period (days)").fill("21");
  await terms.getByRole("button", { name: "Save terms" }).click();
  await expect(page.locator(".ad-flash")).toContainText("Terms updated");
  await expect(page.getByTestId("terms-form").getByLabel("Commission (%)")).toHaveValue("20");
  await expect(page.getByTestId("terms-form").getByLabel("Tier 1 percent")).toHaveValue("25");
  await page.getByRole("button", { name: "Activate now" }).click();
  await expect(page.getByTestId("partner-status")).toHaveText("active");

  // Create and publish a co-branded page
  await page.getByRole("button", { name: "New page" }).click();
  await expect(page.getByTestId("page-status")).toHaveText("draft");
  await expect(page.getByTestId("branding-note")).toBeVisible();
  const editor = page.getByTestId("page-editor");
  await editor.getByLabel("Headline").fill(`Professional development for ${orgName} members`);
  await editor.getByRole("button", { name: "Save page" }).click();
  await expect(page.locator(".ad-flash")).toContainText("Page saved");
  const previewHref = await page.getByTestId("preview-link").getAttribute("href");
  expect(previewHref).toMatch(/^\/partners\/[a-z0-9-]+\?preview=/);
  await page.getByTestId("publish-page").click();
  await expect(page.getByTestId("page-status")).toHaveText("published");
  const slug = previewHref!.split("?")[0];
  const pub = await page.request.get(slug);
  expect(pub.status()).toBe(200);

  // Payout batch: prepare, approve, export, mark paid
  await page.goto("/admin/partners/payouts");
  await expect(page.getByText("Payouts are manual bank transfers.")).toBeVisible();
  await page.getByTestId("prepare-batch").click();
  await expect(page.locator(".ad-flash")).toContainText("Draft batch prepared");
  const batch = page.getByTestId("open-batch").filter({ hasText: aff.name }).first();
  await expect(batch.getByTestId("batch-status")).toHaveText("draft");
  await batch.getByTestId("approve-batch").click();
  const approved = page.getByTestId("open-batch").filter({ hasText: aff.name }).first();
  await expect(approved.getByTestId("batch-status")).toHaveText("approved");
  const [download] = await Promise.all([page.waitForEvent("download"), approved.getByTestId("export-batch").click()]);
  const csv = await (await download.createReadStream()).toArray().then((c) => Buffer.concat(c).toString("utf8"));
  expect(csv).toContain("payee_name");
  expect(csv).toContain(aff.name);
  expect(csv).not.toMatch(/@example\.com/);
  await page.goto("/admin/partners/payouts");
  const exported = page.getByTestId("open-batch").filter({ hasText: aff.name }).first();
  await expect(exported.getByTestId("batch-status")).toHaveText("exported");
  const row = exported.locator("tr", { hasText: aff.name });
  await row.getByLabel(/Bank reference/).fill("BACS-E2E-001");
  await row.getByTestId("mark-paid").click();
  await expect(page.locator(".ad-flash")).toContainText("marked paid");
  await page.goto(`/admin/partners/affiliates/${aff.id}`);
  await expect(page.getByText("BACS-E2E-001")).toBeVisible();

  // Reports API: admin session works
  const viaSession = await page.request.get("/api/admin/partners/report?report=league&format=json");
  expect(viaSession.status()).toBe(200);
  const body = await viaSession.json();
  expect(body.ok).toBe(true);
  expect(JSON.stringify(body)).not.toMatch(/@example\.com/);
});

test("reports API rejects anonymous requests and accepts the bearer token", async ({ baseURL }) => {
  const anon = await pwRequest.newContext({ baseURL });
  const r = await anon.get("/api/admin/partners/report?report=overview");
  expect(r.status()).toBe(401);
  const wrong = await anon.get("/api/admin/partners/report?report=overview", { headers: { authorization: "Bearer not-the-token-0000000000" } });
  expect(wrong.status()).toBe(401);
  const token = process.env.REPORTS_API_TOKEN;
  test.skip(!token, "Set REPORTS_API_TOKEN (and the same secret in .dev.vars) to exercise bearer access");
  const ok = await anon.get("/api/admin/partners/report?report=overview&format=json", { headers: { authorization: `Bearer ${token}` } });
  expect(ok.status()).toBe(200);
  const j = await ok.json();
  expect(j.columns).toEqual(["metric", "value"]);
  const csv = await anon.get("/api/admin/partners/report?report=commissions&format=csv&from=2020-01-01", { headers: { authorization: `Bearer ${token}` } });
  expect(csv.status()).toBe(200);
  expect(csv.headers()["content-type"]).toContain("text/csv");
  expect(await csv.text()).not.toMatch(/@example\.com/);
  await anon.dispose();
});
