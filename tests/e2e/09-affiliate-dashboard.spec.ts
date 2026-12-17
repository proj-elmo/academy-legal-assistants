/**
 * Affiliate dashboard and marketing resources, end to end:
 * non-affiliate and pending/suspended state pages → active affiliate with simulated referral activity
 * (dev-only /api/dev/affiliate, which accrues commission through the real fulfilment path) → overview,
 * links (create, QR, archive), promotional code request, performance, commission ledger and CSV,
 * resource library with personalised graphics, settings (non-secret payout reference only).
 * Throughout: no learner identity is ever shown to the affiliate.
 */
import { test, expect, type Page, type BrowserContext } from "@playwright/test";
import { register, uniqueEmail } from "./helpers";

test.describe.configure({ mode: "serial" });

const tag = Math.random().toString(36).slice(2, 7);
const aff = { name: `Avery Affiliate ${tag}`, email: uniqueEmail("aff") };
let ctx: BrowserContext;
let page: Page;
let code = "";

test.beforeAll(async ({ browser }) => {
  ctx = await browser.newContext({ baseURL: "http://localhost:" + (process.env.E2E_PORT ?? 4321) });
  page = await ctx.newPage();
});
test.afterAll(async () => ctx?.close());

const origin = () => new URL(page.url()).origin;
const dev = async (q: string) => {
  // The local D1 can be briefly locked by a concurrent writer: retry once.
  for (let i = 0; i < 3; i++) {
    const r = await page.request.post(`/api/dev/affiliate${q}`, { headers: { origin: origin() } });
    if (r.ok()) return r.json();
    if (i === 2) expect(r.ok(), await r.text()).toBeTruthy();
    await page.waitForTimeout(1500);
  }
};
const noLearnerIdentity = async () => {
  const html = await page.content();
  expect(html).not.toMatch(/referred\.usr_[^@]*@example\.com/);
  expect(html).not.toContain("Referred Learner");
};

test("a signed-in user without an affiliate account is invited to apply", async () => {
  await register(page, aff.name, aff.email, { listed: false });
  await page.goto("/affiliate");
  await expect(page.getByTestId("affiliate-state")).toHaveAttribute("data-state", "none");
  await expect(page.getByRole("link", { name: /Apply to join/ })).toHaveAttribute("href", "/affiliates/apply");
  const api = await page.request.post("/api/affiliate/links", { data: { destination: "/" }, headers: { origin: origin() } });
  expect(api.status()).toBe(403);
});

test("pending and suspended accounts see their state, with the reason", async () => {
  await dev("?status=pending");
  await page.goto("/affiliate/links");
  await expect(page.getByTestId("affiliate-state")).toHaveAttribute("data-state", "pending");
  await expect(page.locator("h1")).toContainText("being reviewed");
  await dev(`?status=suspended&reason=${encodeURIComponent("Code shared on a voucher site")}`);
  await page.goto("/affiliate");
  await expect(page.getByTestId("affiliate-state")).toHaveAttribute("data-state", "suspended");
  await expect(page.getByTestId("affiliate-state")).toContainText("Code shared on a voucher site");
});

test("an active affiliate sees the overview with funnel, balances and payout", async () => {
  const j = await dev("?status=active&simulate=1");
  code = j.code;
  expect(j.simulated.purchases).toBeGreaterThan(0);
  await page.goto("/affiliate");
  await expect(page.getByTestId("aff-code")).toHaveText(code);
  await expect(page.locator("#af-base")).toHaveValue(new RegExp(`/r/${code}$`));
  await expect(page.getByTestId("aff-kpis")).toContainText("Referral clicks");
  await expect(page.getByTestId("aff-balances")).toContainText(/£\d/);
  await expect(page.getByTestId("aff-eligibility")).toContainText(/payout details|threshold|included/);
  await expect(page.getByTestId("aff-tier")).toContainText(/Standard|Enhanced|Premier|Individual/);
  // The quick builder updates the link as the campaign is typed.
  await page.getByLabel("Destination").selectOption("/first-day");
  await page.getByLabel(/Campaign/).fill("My Newsletter!");
  await expect(page.locator("#lb-out")).toHaveValue(new RegExp(`/r/${code}\\?to=%2Ffirst-day&c=my-newsletter$`));
  await noLearnerIdentity();
});

test("referral links: create, QR for the owner only, archive", async () => {
  await page.goto("/affiliate/links");
  await page.getByLabel("Destination").selectOption("/pricing");
  await page.getByLabel("Campaign identifier").fill("spring-email");
  await page.getByLabel(/^Label/).fill(`E2E link ${tag}`);
  await page.getByRole("button", { name: "Create link" }).click();
  const card = page.locator(".af-link", { hasText: `E2E link ${tag}` });
  await expect(card).toBeVisible();
  await expect(card.locator("input[readonly]")).toHaveValue(/\/r\/[A-Z0-9]+\?to=%2Fpricing&c=spring-email&l=lnk_/);
  const id = await card.getAttribute("data-link");
  const qr = await page.request.get(`/api/affiliate/qr/${id}.svg`);
  expect(qr.ok()).toBeTruthy();
  expect(qr.headers()["content-type"]).toContain("image/svg+xml");
  expect(await qr.text()).toContain("<svg");
  // Destinations outside the allow-list and cross-origin requests are refused.
  const badDest = await page.request.post("/api/affiliate/links", { data: { destination: "https://evil.example/" }, headers: { origin: origin() } });
  expect(badDest.status()).toBe(400);
  const xo = await page.request.post("/api/affiliate/links", { data: { destination: "/" }, headers: { origin: "https://evil.example" } });
  expect(xo.status()).toBe(403);
  await card.getByRole("button", { name: "Archive" }).click();
  await expect(page.locator(".af-link", { hasText: `E2E link ${tag}` })).toHaveCount(0);
  await page.getByRole("link", { name: /Show archived/ }).click();
  await expect(page.locator(".af-link.is-archived", { hasText: `E2E link ${tag}` })).toBeVisible();
  await expect(page.getByTestId("aff-campaigns")).toBeVisible();

  // Another user cannot fetch this affiliate's QR codes.
  const other = await ctx.browser()!.newContext({ baseURL: "http://localhost:" + (process.env.E2E_PORT ?? 4321) });
  const op = await other.newPage();
  await register(op, `Other ${tag}`, uniqueEmail("affother"), { listed: false });
  expect((await op.request.get(`/api/affiliate/qr/${id}.svg`)).status()).toBe(404);
  await other.close();
});

test("promotional codes: issued codes listed, one request at a time", async () => {
  await page.goto("/affiliate/codes");
  await expect(page.getByTestId("aff-codes")).toContainText(`${code}10`.slice(0, 20));
  await page.getByLabel("10% off").check();
  await page.getByLabel(/Preferred code/).fill(`${code}X`.slice(0, 16));
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(page.getByTestId("aff-code-pending")).toContainText("10% code");
  const again = await page.request.post("/api/affiliate/code-request", { data: { percent: 5 }, headers: { origin: origin() } });
  expect(again.status()).toBe(400);
  expect((await again.json()).error).toContain("already");
  const notAllowed = await page.request.post("/api/affiliate/code-request", { data: { percent: 50 }, headers: { origin: origin() } });
  expect(notAllowed.status()).toBe(400);
});

test("performance: ranges, comparison, funnel, campaign and product tables", async () => {
  await page.goto("/affiliate/performance?range=90");
  await expect(page.getByRole("link", { name: "90 days" })).toHaveAttribute("aria-current", "true");
  await expect(page.getByTestId("aff-compare")).toContainText("Commission earned");
  await expect(page.getByTestId("aff-funnel")).toContainText("Registrations");
  await expect(page.locator("svg.af-chart")).toHaveCount(3);
  await page.getByText("Show the data as a table").click();
  await expect(page.getByTestId("aff-series-table")).toBeVisible();
  await expect(page.getByTestId("aff-products")).toContainText("ALA");
  await page.goto("/affiliate/performance?range=365");
  await expect(page.getByRole("link", { name: "Monthly" })).toHaveAttribute("aria-current", "true");
  await noLearnerIdentity();
});

test("commissions: ledger with adjustments, payouts and CSV statement", async () => {
  await page.goto("/affiliate/commissions");
  const ledger = page.getByTestId("aff-ledger");
  await expect(ledger).toContainText("Refund adjustment");
  await expect(ledger.locator("tr.is-neg").first()).toBeVisible();
  await expect(ledger).toContainText(/Approval due/);
  await expect(page.getByTestId("aff-payouts")).toContainText("Paid");
  await expect(page.getByTestId("aff-payout-elig")).toContainText("Next payout run");
  const csv = await page.request.get("/affiliate/statement.csv");
  expect(csv.ok()).toBeTruthy();
  expect(csv.headers()["content-type"]).toContain("text/csv");
  const body = await csv.text();
  expect(body.split("\r\n")[0]).toBe("date,entry_id,entry,product,campaign,payment_gbp,net_ex_vat_gbp,rate_percent,commission_gbp,status,approval_due,payout_id,note");
  expect(body).toContain("Refund adjustment");
  expect(body).not.toContain("@");
  const month = new Date().toISOString().slice(0, 7);
  expect((await page.request.get(`/affiliate/statement.csv?month=${month}`)).ok()).toBeTruthy();
  await noLearnerIdentity();
});

test("resources: personalised graphics, copy with disclosure and the affiliate's link", async () => {
  await page.goto("/affiliate/resources");
  await expect(page.locator(".af-disclose")).toContainText("Always disclose");
  const img = page.locator(`img[src="/partner-assets/mpu-free-lesson.svg?code=${code}"]`);
  await expect(img).toHaveCount(1);
  const svg = await page.request.get(`/partner-assets/linkedin-certification.svg?code=${code}`);
  expect(svg.ok()).toBeTruthy();
  const text = await svg.text();
  expect(text).toContain(`Referral code ${code}`);
  expect(text).toContain("GSN Badge");
  const unknown = await (await page.request.get("/partner-assets/story-free-lesson.svg?code=NOTACODE99")).text();
  expect(unknown).not.toContain("NOTACODE99");
  expect((await page.request.get("/partner-assets/huge-free-lesson.svg")).status()).toBe(404);
  const caption = page.locator("textarea#rt-res-cap-linkedin-free");
  await expect(caption).toHaveValue(new RegExp(`/r/${code}\\?to=%2Ffirst-day`));
  await expect(caption).toHaveValue(/may earn a commission/);
  await expect(page.locator("textarea#rt-res-faq-cost")).toHaveValue(/£\d/);
  await page.getByRole("button", { name: /^Social captions/ }).click();
  await expect(page.locator("[data-res='res-faq-cost']")).toBeHidden();
  await expect(page.locator("[data-res='res-cap-x']")).toBeVisible();
});

test("settings: payout reference only, never a full account number; preferences", async () => {
  await page.goto("/affiliate/settings");
  await expect(page.getByTestId("aff-contact-email")).toHaveText(aff.email);
  const full = await page.request.post("/api/affiliate/settings", { data: { section: "payout", holder: "A Person", bank: "Bank", last4: "12345678", sortLast2: "56" }, headers: { origin: origin() } });
  expect(full.status()).toBe(400);
  const sneaky = await page.request.post("/api/affiliate/settings", { data: { section: "payout", holder: "A Person 12345678", bank: "Bank", last4: "1234", sortLast2: "56" }, headers: { origin: origin() } });
  expect(sneaky.status()).toBe(400);
  await page.getByLabel("Account holder name").fill("Avery Affiliate");
  await page.getByLabel("Bank name").fill("Example Bank");
  await page.getByLabel(/Last 4 digits/).fill("4321");
  await page.getByLabel(/Last 2 digits/).fill("09");
  await page.getByRole("button", { name: /Save payout reference/ }).click();
  await expect(page.getByTestId("aff-payout-ref")).toContainText("•••• 4321");
  await page.getByTestId("aff-consent").check();
  await page.getByRole("button", { name: "Save preference" }).click();
  await expect(page.locator("[data-af-error].is-ok")).toContainText("We will email you");
  await page.reload();
  await expect(page.getByTestId("aff-consent")).toBeChecked();
  await page.goto("/affiliate");
  await expect(page.getByTestId("aff-eligibility")).not.toContainText("Add payout details");
});
