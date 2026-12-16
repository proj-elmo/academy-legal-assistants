import { test, expect, type Page } from "@playwright/test";
import { register, uniqueEmail, post, adminPage } from "./helpers";

/**
 * Practice, simulation and operations journeys:
 * a learner works a simulation through the workspace UI to a debrief, uses revision, flashcards and the daily challenge;
 * an admin changes the certification price (reflected publicly, then reset) and refunds an enrolment.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
const learner = { name: `Practice Learner ${Math.random().toString(36).slice(2, 6)}`, email: uniqueEmail("practice") };

test.beforeAll(async ({ browser }) => {
  const ctx = await browser.newContext();
  page = await ctx.newPage();
  await register(page, learner.name, learner.email);
  const r = await post(page, "/api/dev/unlock?assessments=none&sims=all", {});
  expect(r.ok()).toBeTruthy();
});

test.afterAll(async () => { await page.context().close(); });

test("simulation: brief → workspace → submit → debrief", async () => {
  await page.goto("/simulations");
  const first = page.locator('main a[href^="/simulations/"]').first();
  const href = await first.getAttribute("href");
  expect(href).toBeTruthy();
  await page.goto(href!);
  await page.getByRole("button", { name: /Enter the workspace|Start a new attempt/ }).first().click();
  await expect(page.locator("[data-submit]")).toBeVisible();
  // The briefing opens first on a new attempt.
  const brief = page.locator("[data-brief]");
  if (await brief.evaluate((d: HTMLDialogElement) => d.open)) await brief.getByRole("button", { name: "Back to work" }).click();
  await page.locator("[data-submit]").click();
  await page.locator("[data-confirm-dlg]").getByRole("button", { name: "Submit for marking" }).click();
  await page.waitForURL(/attempt=/);
  await expect(page.locator("main")).toContainText(/debrief|score|feedback/i);
  await expect(page.locator("main")).toContainText(/%/);
  await page.waitForLoadState("networkidle");
});

test("revision answers a question and reports marking", async () => {
  await page.goto("/revision");
  await expect(page.locator("h1")).toBeVisible();
  const ids = await page.evaluate(() => [...document.querySelectorAll("script[type='application/json']")].map((s) => s.textContent ?? "").join(""));
  const qid = /"id":"(m\d\d-q\d+)"/.exec(ids)?.[1] ?? "m01-q001";
  const r = await post(page, "/api/practice/revision", { questionId: qid, response: ["a"] });
  expect(r.ok()).toBeTruthy();
  const body = await r.json();
  expect(typeof body.correct).toBe("boolean");
});

test("flashcards: flip and grade one card", async () => {
  await page.goto("/flashcards");
  await page.locator("[data-start]").click();
  await page.locator("[data-flip]").click();
  await page.locator('[data-g="2"]').click();
  await expect(page.locator("[data-stage]")).toContainText(/Card 2 of|Session complete/);
});

test("daily challenge accepts one answer", async () => {
  await page.goto("/daily");
  const submit = page.getByRole("button", { name: "Submit answer" });
  if (await submit.count()) {
    await page.keyboard.press("1");
    await submit.click();
    await expect(page.locator("[data-daily]")).toContainText(/Come back tomorrow|already answered/);
  } else {
    await expect(page.locator("main")).toContainText(/daily|tomorrow/i);
  }
});

test("admin: price change appears on /pricing, then resets; refund marks enrolment refunded", async ({ browser }) => {
  const admin = await adminPage(browser);
  const ctx = admin.context();
  await admin.goto("/admin/settings");
  const field = admin.locator("#pricing-certificationPence");
  await field.fill("123.45");
  await admin.locator("#pricing").getByRole("button", { name: "Save pricing" }).click();
  await admin.goto("/pricing");
  await expect(admin.locator("main")).toContainText("£123.45");

  await admin.goto("/admin/settings");
  admin.once("dialog", (d) => d.accept());
  await admin.locator("#pricing").getByRole("button", { name: "Reset to defaults" }).click();
  await admin.waitForLoadState("networkidle");
  await admin.goto("/pricing");
  await expect(admin.locator("main")).not.toContainText("£123.45");

  // A separate buyer pays through mock checkout; the admin refunds it in full.
  const buyerCtx = await browser.newContext();
  const buyer = await buyerCtx.newPage();
  const buyerEmail = uniqueEmail("refund");
  await register(buyer, "Refund Buyer", buyerEmail);
  await buyer.goto("/checkout/enrol");
  await buyer.locator('input[name="terms"]').check();
  await buyer.locator('input[name="digital"]').check();
  await buyer.locator('button[value="pay"]').click();
  await buyer.waitForURL(/\/checkout\/test/);
  await buyer.getByRole("button", { name: "Pay (test)" }).click();
  await buyer.waitForURL(/\/checkout\/success|\/dashboard|\/learn/);
  await buyerCtx.close();

  await admin.goto(`/admin/payments?q=${encodeURIComponent(buyerEmail)}`);
  admin.once("dialog", (d) => d.accept());
  await admin.getByRole("button", { name: "Refund" }).first().click();
  await expect(admin.locator("body")).toContainText(/Refund issued/);
  await admin.goto(`/admin/payments?q=${encodeURIComponent(buyerEmail)}`);
  await expect(admin.locator("main table")).toContainText(/refunded/i);
  await expect(admin.getByRole("button", { name: "Refund" })).toHaveCount(0);
  await ctx.close();
});
