/**
 * The whole referral journey on real routes (mock payments): an affiliate applies, verifies and is
 * auto-approved; creates a campaign link; a visitor who accepts analytics cookies follows it, takes
 * the free lesson, registers and buys ALA Complete in instalments; a second visitor who declines
 * cookies is still attributed by registering through the referral URL and buys ALA Certification.
 * Commission accrues per collected payment, a partial refund reverses part of it, the holding period
 * passes, an administrator approves, batches, exports and pays; the affiliate sees the statement
 * without any learner identity, and neither learners nor the affiliate can see what is not theirs.
 */
import { test, expect, type Browser, type Page } from "@playwright/test";
import { adminPage, distinctIp, uniqueEmail } from "./helpers";

test.describe.configure({ mode: "serial" });

const base = "http://localhost:" + (process.env.E2E_PORT ?? 4321);
const UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const affiliate = { name: "Jordan Ellis", email: uniqueEmail("journey-aff") };
const buyer1 = { name: "Casey Morgan", email: uniqueEmail("journey-b1") };
const buyer2 = { name: "Riley Shaw", email: uniqueEmail("journey-b2") };
let aff: Page;
let code = "";
let linkUrl = "";
let linkId = "";

async function newPage(browser: Browser, consent?: "analytics" | "essential") {
  const ctx = await browser.newContext({ baseURL: base, userAgent: UA });
  if (consent) await ctx.addCookies([{ name: "ala_consent", value: consent, url: base }]);
  const page = await ctx.newPage();
  await distinctIp(page);
  return page;
}

async function followEmailLink(page: Page, email: string) {
  const { url } = await (await page.request.get(`/api/dev/last-link?to=${encodeURIComponent(email)}`)).json();
  expect(url, "sign-in link").toBeTruthy();
  await page.goto(new URL(url).pathname + new URL(url).search);
  await page.getByTestId("confirm-signin").click();
}

async function registerAt(page: Page, path: string, who: { name: string; email: string }) {
  await page.goto(path);
  await page.getByLabel("Full name").fill(who.name);
  await page.getByLabel("Email address").fill(who.email);
  await page.getByLabel(/Years of experience/).fill("2");
  await page.getByLabel(/I accept the/).check();
  await page.getByRole("button", { name: /Email me a sign-in link/ }).click();
  await expect(page.getByTestId("check-email")).toBeVisible();
  await followEmailLink(page, who.email);
  await page.waitForURL(/\/dashboard|\/learn/);
}

async function checkout(page: Page, product: "complete" | "certification", plan: "upfront" | "instalments") {
  await page.goto(`/checkout/enrol?product=${product}&plan=${plan}`);
  if (plan === "instalments") await page.locator('input[name="instalment_ack"]').check();
  await page.locator('input[name="terms"]').check();
  await page.locator('input[name="digital"]').check();
  await page.locator('button[value="pay"]').click();
  await page.waitForURL(/\/checkout\/test/);
  await page.getByRole("button", { name: "Pay (test)" }).click();
  await page.waitForURL(/\/checkout\/success/);
}

const state = async (page: Page) => (await (await page.request.get("/api/dev/journey?action=state")).json()) as {
  ok: boolean; partnerId: string; code: string;
  ledger: { entry_type: string; status: string; amount_pence: number; product: string; payout_id: string | null }[];
  payouts: { id: string; status: string; amount_pence: number; batch_id: string | null }[];
};
const sum = (rows: { amount_pence: number }[]) => rows.reduce((n, r) => n + r.amount_pence, 0);

test("1–3. an affiliate applies, verifies the email and is approved automatically", async ({ browser }) => {
  aff = await newPage(browser);
  await aff.goto("/affiliates/apply");
  await aff.getByLabel("Full name").fill(affiliate.name);
  await aff.getByLabel("Email address").fill(affiliate.email);
  await aff.getByLabel("Country of residence").selectOption("United Kingdom");
  await aff.getByLabel(/^Website/).fill("https://jordan-ellis-careers.example.com");
  await aff.getByLabel("Audience type").selectOption("Legal careers content");
  await aff.getByLabel(/How do you intend to promote/).fill("Careers articles and a newsletter for people starting in legal support roles, with clear affiliate disclosure.");
  await aff.getByLabel(/I accept the affiliate programme terms/).check();
  await aff.getByRole("button", { name: /Submit application/ }).click();
  await expect(aff.getByTestId("check-email")).toBeVisible();
  await followEmailLink(aff, affiliate.email);
  await aff.waitForURL(/\/affiliate\/activate/);
  await expect(aff.getByTestId("affiliate-status")).toHaveAttribute("data-status", "active");
  const s = await state(aff);
  expect(s.ok).toBe(true);
  code = s.code;
  expect(code).toMatch(/^[A-Z0-9]{4,}$/);
});

test("4. the affiliate creates a campaign link to the free lesson and sets a payout reference", async () => {
  const origin = base;
  const r = await aff.request.post("/api/affiliate/links", { data: { destination: "/first-day", campaign: "spring-newsletter", label: "Newsletter" }, headers: { origin, accept: "application/json" } });
  expect(r.ok()).toBeTruthy();
  const body = await r.json();
  linkUrl = body.link.url;
  linkId = body.link.id;
  expect(linkUrl).toContain(`/r/${code}`);
  const p = await aff.request.post("/api/affiliate/settings", { data: { section: "payout", holder: "Jordan Ellis", bank: "Example Bank", last4: "1234", sortLast2: "56" }, headers: { origin, accept: "application/json" } });
  expect(p.ok()).toBeTruthy();
  await aff.goto("/affiliate/links");
  await expect(aff.locator("main")).toContainText("spring-newsletter");
});

test("5–9. a consenting visitor follows the link, takes the free lesson, registers and buys in instalments", async ({ browser }) => {
  const page = await newPage(browser, "analytics");
  const path = new URL(linkUrl).pathname + new URL(linkUrl).search;
  await page.goto(path);
  await expect(page).toHaveURL(/\/first-day/);
  expect((await page.context().cookies()).some((c) => c.name === "ala_ref")).toBe(true);
  const start = await page.request.post("/api/free/start", { data: {}, headers: { origin: base } });
  expect(start.ok()).toBeTruthy();
  await registerAt(page, "/register", buyer1);
  await checkout(page, "complete", "instalments");
  await expect(page.getByTestId("enrolled-product")).toContainText("1 of 3 paid");

  let s = await state(aff);
  const first = s.ledger.filter((r) => r.entry_type === "accrual");
  expect(first).toHaveLength(1);
  expect(first[0]).toMatchObject({ status: "pending", product: "complete" });
  expect(first[0].amount_pence).toBeGreaterThan(0);

  // 10. The next instalment accrues commission when it is collected; a failed one does not.
  const fail = await page.request.post("/api/dev/instalment?outcome=fail", { data: {}, headers: { origin: base } });
  expect(fail.ok()).toBeTruthy();
  s = await state(aff);
  expect(s.ledger.filter((r) => r.entry_type === "accrual")).toHaveLength(1);
  const paid = await page.request.post("/api/dev/instalment?outcome=pay", { data: {}, headers: { origin: base } });
  expect(paid.ok()).toBeTruthy();
  s = await state(aff);
  expect(s.ledger.filter((r) => r.entry_type === "accrual")).toHaveLength(2);

  // 11. A partial refund of that instalment reverses a proportionate part of its commission.
  const before = sum(s.ledger);
  const refund = await page.request.post("/api/dev/journey?action=refund&pence=1000", { data: {}, headers: { origin: base } });
  expect((await refund.json()).ok).toBe(true);
  s = await state(aff);
  const adj = s.ledger.filter((r) => r.entry_type === "refund");
  expect(adj).toHaveLength(1);
  expect(adj[0].amount_pence).toBeLessThan(0);
  expect(sum(s.ledger)).toBe(before + adj[0].amount_pence);

  // 19. A learner cannot see the affiliate's data.
  await page.goto("/affiliate");
  await expect(page.locator("main")).not.toContainText(code);
  expect((await page.request.get(`/api/affiliate/qr/${linkId}.svg`)).ok()).toBe(false);
  const csv = await page.request.get("/affiliate/statement.csv");
  expect(csv.ok() && (await csv.text()).includes(code)).toBe(false);
  await page.context().close();
});

test("12. a visitor who declines cookies is still attributed by registering through the referral URL", async ({ browser }) => {
  const page = await newPage(browser, "essential");
  await page.goto(`/qualification?ref=${code}&c=declined-cookies`);
  expect((await page.context().cookies()).some((c) => c.name === "ala_ref")).toBe(false);
  await registerAt(page, `/register?ref=${code}&c=declined-cookies`, buyer2);
  await checkout(page, "certification", "upfront");
  const s = await state(aff);
  const cert = s.ledger.filter((r) => r.entry_type === "accrual" && r.product === "certification");
  expect(cert).toHaveLength(1);
  await page.context().close();
});

test("13–14. the affiliate dashboard shows the funnel and pending commission without learner identity", async () => {
  await aff.goto("/affiliate");
  const main = aff.locator("main");
  await expect(main).toContainText(code);
  await expect(main).not.toContainText(buyer1.email);
  await expect(main).not.toContainText(buyer1.name);
  await aff.goto("/affiliate/performance?range=30");
  await expect(aff.locator("main")).toContainText("spring-newsletter");
  await aff.goto("/affiliate/commissions");
  await expect(aff.locator("main")).not.toContainText(buyer2.email);
  const csv = await aff.request.get("/affiliate/statement.csv");
  expect(csv.ok()).toBeTruthy();
  const text = await csv.text();
  for (const who of [buyer1, buyer2]) { expect(text).not.toContain(who.email); expect(text).not.toContain(who.name); }
});

test("15–18. after the holding period an administrator approves, batches, exports and pays", async ({ browser }) => {
  const age = await aff.request.post("/api/dev/journey?action=age", { data: {}, headers: { origin: base } });
  expect(age.ok()).toBeTruthy();
  const admin = await adminPage(browser);
  const o = { origin: base };
  await admin.request.post("/api/admin/partners/commissions", { form: { action: "approve-due" }, headers: o, maxRedirects: 0 });
  let s = await state(aff);
  expect(s.ledger.some((r) => r.status === "pending")).toBe(false);
  const approved = sum(s.ledger.filter((r) => r.status === "approved"));
  expect(approved).toBeGreaterThanOrEqual(5000);

  await admin.request.post("/api/admin/partners/payouts", { form: { action: "prepare" }, headers: o, maxRedirects: 0 });
  s = await state(aff);
  const payout = s.payouts.at(-1)!;
  expect(payout).toMatchObject({ status: "draft", amount_pence: approved });
  await admin.request.post("/api/admin/partners/payouts", { form: { action: "approve", batch: payout.batch_id! }, headers: o, maxRedirects: 0 });
  const exported = await admin.request.post("/api/admin/partners/payouts", { form: { action: "export", batch: payout.batch_id! }, headers: o });
  expect(exported.headers()["content-type"]).toContain("text/csv");
  const csv = await exported.text();
  expect(csv).toContain(payout.id);
  expect(csv).not.toContain(affiliate.email);
  expect(csv).not.toContain(buyer1.email);
  await admin.request.post("/api/admin/partners/payouts", { form: { action: "paid", payout: payout.id, reference: "BACS-TEST-001" }, headers: o, maxRedirects: 0 });
  s = await state(aff);
  expect(s.payouts.at(-1)!.status).toBe("paid");
  expect(s.ledger.filter((r) => r.payout_id === payout.id).every((r) => r.status === "paid")).toBe(true);
  const outbox = await aff.request.get(`/dev/outbox?to=${encodeURIComponent(affiliate.email)}`);
  if (outbox.ok()) expect(await outbox.text()).toMatch(/payout|paid/i);
  await admin.context().close();
});

test("19–20. permissions: the affiliate cannot reach administration or other partners' data", async () => {
  const adminPageRes = await aff.request.get("/admin/partners", { maxRedirects: 0 });
  expect([302, 303, 401, 403, 404]).toContain(adminPageRes.status());
  const report = await aff.request.get("/api/admin/partners/report?report=league");
  expect([401, 403]).toContain(report.status());
  const otherQr = await aff.request.get("/api/affiliate/qr/lnk_doesnotexist.svg");
  expect(otherQr.ok()).toBe(false);
  const org = await aff.request.get("/partner/prt_doesnotexist", { maxRedirects: 0 });
  expect(org.ok()).toBe(false);
  await aff.context().close();
});
