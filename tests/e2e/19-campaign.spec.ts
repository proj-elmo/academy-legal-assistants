import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { adminPage, distinctIp, uniqueEmail } from "./helpers";

/**
 * Campaign landing pages (/welcome/<slug>): an admin creates a campaign from the legal support
 * candidates template, previews and publishes it; a visitor uses the page, takes the free lesson,
 * registers (not listed in the directory by default), enrols with a mock payment, and the campaign
 * report attributes the visit, account, purchase and revenue.
 */
test.describe.configure({ mode: "serial" });
const lesson = JSON.parse(readFileSync("content/free/first-day.json", "utf8"));
const slug = `cand-${Date.now().toString(36)}`;
let campaignId = "";

async function completeLesson(page: Page) {
  const scene = (id: string) => expect(page.locator(`[data-scene="${id}"]`)).toBeVisible();
  await scene("orientation");
  const orient = page.locator('[data-scene="orientation"]');
  for (const [item, label] of [["o1", "Accounts"], ["o2", "Risk & compliance"], ["o3", "IT & records"]]) {
    await orient.locator(`[data-item="${item}"] [data-choice]`, { hasText: label }).click();
    await expect(orient.locator(`[data-item="${item}"] [data-fb]`)).toBeVisible();
  }
  await orient.locator("[data-next]").click();
  await scene("inbox");
  const inbox = page.locator('[data-scene="inbox"]');
  for (const [id, action] of [["e1", "alert"], ["e2", "report"], ["e3", "now"], ["e4", "report"], ["e5", "now"], ["e6", "file"]]) {
    await inbox.locator(`[data-open="${id}"]`).click();
    await inbox.locator(`#mail-${id} [data-choice="${action}"]`).click();
    await expect(inbox.locator(`#mail-${id} [data-fb]`)).toBeVisible();
  }
  await inbox.locator("[data-next]").click();
  await scene("document");
  const doc = page.locator('[data-scene="document"]');
  for (const e of lesson.exercises.document.errors) await doc.locator(`[data-seg="${e.segment}"]`).click();
  await doc.getByRole("button", { name: /Send my corrections/ }).click();
  await expect(doc.locator("[data-doc-fb]")).toBeVisible();
  await doc.locator("[data-next]").click();
  await scene("call");
  const call = page.locator('[data-scene="call"]');
  for (const pick of [/not able to discuss anyone/, /make sure Daniel Reyes knows today/, /attendance note/]) {
    const btn = call.locator(".fd-reply", { hasText: pick });
    await expect(btn).toBeVisible({ timeout: 15_000 });
    await btn.click();
  }
  await expect(call.locator("[data-call-state]")).toHaveText("Call ended", { timeout: 15_000 });
  await call.locator("[data-next]").click();
  await scene("quiz");
  const quiz = page.locator('[data-scene="quiz"]');
  const card = (id: string) => quiz.locator(`[data-item="${id}"]`);
  const check = async (id: string, last = false) => {
    await card(id).getByRole("button", { name: "Check answer" }).click();
    await expect(card(id).locator("[data-fb]")).toBeVisible();
    if (!last) await card(id).locator("[data-qnext]").click();
  };
  await card("q1").getByLabel("The conduct of litigation").check();
  await check("q1");
  await card("q2").getByLabel("A client's mobile phone number", { exact: false }).check();
  await check("q2");
  await card("q3").getByLabel("False").check();
  await check("q3");
  for (const [l, r] of Object.entries(lesson.exercises.quiz.items[3].key as Record<string, string>)) await card("q4").locator(`[data-match="${l}"]`).selectOption(r);
  await check("q4");
  await card("q5").locator("[data-move]:not([disabled])").first().click();
  await check("q5");
  await card("q6").getByLabel(/Tell your supervisor straight away/).check();
  await check("q6", true);
  await quiz.locator("[data-next]").click();
  await scene("results");
}

test("an admin creates, previews and publishes a campaign from the template", async ({ browser }) => {
  const admin = await adminPage(browser);
  admin.on("dialog", (d) => d.accept());
  await admin.goto("/admin/campaigns");
  const form = admin.getByTestId("new-campaign-form");
  await form.getByLabel("Template").selectOption("legal-support-candidates");
  await form.getByLabel("Name").fill(`Candidates e2e ${slug}`);
  await form.getByLabel("Address").fill(slug);
  await form.getByRole("button", { name: "Create draft" }).click();
  await admin.waitForURL(/\/admin\/campaigns\/cmp_[^/]+\/edit/);
  campaignId = admin.url().match(/campaigns\/(cmp_[^/]+)/)![1]!;
  await expect(admin.getByTestId("campaign-status")).toHaveText("draft");

  // Drafts are private: 404 without the preview token, visible with it (variant forced by ?v=).
  const anon = await browser.newContext();
  const ap = await anon.newPage();
  expect((await ap.goto(`/welcome/${slug}`))?.status()).toBe(404);
  const preview = await admin.getByTestId("preview-link").getAttribute("href");
  const pu = new URL(preview!, "http://x");
  await ap.goto(`${pu.pathname}${pu.search}&v=b`);
  await expect(ap.getByTestId("campaign-preview")).toBeVisible();
  await expect(ap.getByRole("heading", { level: 1 })).toHaveText("Develop the skills UK law firms expect from legal assistants in 2027.");
  await anon.close();

  // Reset to the template keeps the address and status.
  await admin.getByTestId("reset-template").click();
  await expect(admin.locator(".ad-flash")).toContainText(/reset to the latest template/);
  await expect(admin.getByTestId("campaign-status")).toHaveText("draft");

  // Edit the copy, then publish.
  await admin.getByLabel("Eyebrow").fill("Professional certification for legal support");
  await admin.locator("#x-status").selectOption("running");
  await admin.getByTestId("save-campaign").click();
  await expect(admin.locator(".notice-ok, .flash-ok, [role=status]").first()).toContainText(/saved/i);
  await admin.getByTestId("publish-campaign").click();
  await expect(admin.getByTestId("campaign-status")).toHaveText("published");
  await admin.context().close();
});

test("a referred candidate goes from the landing page through the free lesson to a paid enrolment", async ({ browser }) => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await distinctIp(page);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));

  const res = await page.goto(`/welcome/${slug}`);
  expect(res?.status()).toBe(200);
  expect(res?.headers()["x-robots-tag"]).toContain("noindex");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await expect(page.getByText("Professional certification for legal support")).toBeVisible();
  await expect(page.locator("body")).not.toContainText("Legal Virtual Assistants");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.locator(".cw-free-note").first()).toContainText(/No payment details/i);

  // The calls to action carry the campaign context and nothing personal.
  const cta = page.getByTestId("cw-cta-primary");
  await expect(cta).toHaveAttribute("href", new RegExp(`^/first-day\\?cx=${slug}(~|%7E)[a-z]`));

  // Directory: filtering by availability leaves only certified profiles; a profile opens.
  const dx = page.locator("[data-dx]");
  await dx.getByLabel("Availability").selectOption("Available now");
  await expect(dx.locator("[data-dx-count]")).not.toContainText(/^\s*0 /);
  const visibleRegistered = dx.locator("[data-dx-row]:not([hidden]) .cw-t-free");
  await expect(visibleRegistered).toHaveCount(0);
  await dx.locator("[data-dx-row]:not([hidden]) [data-dx-open]").first().click();
  await expect(dx.locator("[data-dx-card]:not([hidden])")).toHaveCount(1);
  await dx.locator("[data-dx-card]:not([hidden]) [data-dx-enquire]").click();
  await expect(dx.locator("[data-dx-card]:not([hidden]) [data-dx-enq-note]")).toBeVisible();

  // Enquiries inbox illustration: opening a thread shows it, and arranged work where there is some.
  const ib = page.locator("[data-ib]");
  await ib.locator("[data-ib-open]").nth(1).click();
  await expect(ib.locator("[data-ib-thread]:not([hidden])")).toHaveCount(1);
  await expect(ib.locator("[data-ib-thread]:not([hidden]) .cw-ib-arranged")).toBeVisible();

  // Learning tabs are keyboard operable.
  await page.getByRole("tab", { name: "Final examination" }).click();
  await expect(page.locator("#ls-panel-exam")).toBeVisible();

  // Pricing and FAQ.
  await expect(page.getByRole("heading", { name: "ALA Complete" })).toBeVisible();
  await expect(page.getByTestId("complete-saving")).toContainText("you save");
  await expect(page.locator(".cw-plan-feature .cw-ribbon")).toHaveText("Recommended");
  await expect(page.locator(".cw-faq-list details")).toHaveCount(12);

  // Free lesson, then register from the results.
  await cta.click();
  await expect(page).toHaveURL(new RegExp(`/first-day\\?cx=${slug}`));
  await page.waitForLoadState("load");
  await page.getByLabel(/What should we call you/).fill("Priya");
  await page.getByRole("button", { name: /Begin the lesson/ }).click();
  await completeLesson(page);
  const results = page.locator('[data-scene="results"]');
  await results.locator("[data-register]").click();
  await expect(page).toHaveURL(/\/register\?.*cx=/);
  // Campaign sign-ups are not listed in the directory unless they choose to be.
  await expect(page.getByLabel(/List my basic profile/)).not.toBeChecked();
  const email = uniqueEmail("campaign");
  await page.getByLabel("Full name").fill("Priya Shah");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel(/I accept the/).check();
  await page.getByRole("button", { name: /Email me a sign-in link/ }).click();
  await expect(page.getByTestId("check-email")).toBeVisible();
  const { url } = await (await page.request.get(`/api/dev/last-link?to=${encodeURIComponent(email)}`)).json();
  await page.goto(new URL(url).pathname + new URL(url).search);
  await page.getByTestId("confirm-signin").click();
  await page.waitForURL(/\/first-day\/results/);
  await expect(page.getByTestId("campaign-skills")).toBeVisible();
  await expect(page.locator("#fdr-path")).toBeVisible();

  // Enrol from the results page offer: the checkout link keeps the campaign context.
  const enrol = page.locator('a[href*="/checkout/enrol?product=complete&plan=upfront"]').first();
  await expect(enrol).toHaveAttribute("href", /cx=/);
  await enrol.click();
  await page.locator('input[name="terms"]').check();
  await page.locator('input[name="digital"]').check();
  await page.locator("button.co-pay").click();
  await page.waitForURL(/\/checkout\/test/);
  await page.getByRole("button", { name: "Pay (test)" }).click();
  await page.waitForURL(/\/checkout\/success/);

  // Not in the public directory.
  const dir = await page.request.get(`/directory?q=${encodeURIComponent("Priya Shah")}`);
  expect(await dir.text()).not.toContain(email);
  expect(errors).toEqual([]);
  await ctx.close();
});

test("the campaign report attributes the visit, account, purchase and revenue", async ({ browser }) => {
  const admin = await adminPage(browser);
  await admin.goto(`/admin/campaigns/${campaignId}`);
  await expect(admin.getByTestId("cstep-visits")).not.toHaveText("0");
  await expect(admin.getByTestId("cstep-lesson_start")).toHaveText("1");
  await expect(admin.getByTestId("cstep-lesson_complete")).toHaveText("1");
  await expect(admin.getByTestId("cstep-register")).toHaveText("1");
  await expect(admin.getByTestId("cstep-checkout")).toHaveText("1");
  await expect(admin.getByTestId("cstep-purchase")).toHaveText("1");
  await expect(admin.getByTestId("kpi-revenue")).not.toHaveText("£0.00");
  await expect(admin.getByTestId("verdict")).toContainText("Not enough data");
  await admin.context().close();
});

test("unknown campaign addresses 404 and campaign pages stay out of the sitemap", async ({ page }) => {
  expect((await page.goto("/welcome/does-not-exist"))?.status()).toBe(404);
  const sm = await page.request.get("/sitemap-0.xml");
  if (sm.ok()) expect(await sm.text()).not.toContain("/welcome/");
});
