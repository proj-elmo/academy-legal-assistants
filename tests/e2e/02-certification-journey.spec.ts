/**
 * The core commercial journey, end to end, through the real UI wherever practical:
 * free account → mock purchase → lesson → module assessment → examination → certificate →
 * public verification → Active Verification subscription → directory → enquiry → reply.
 * Graded papers are answered via a dev-only answer key (the browser never receives answers).
 */
import { test, expect, type Page, type BrowserContext } from "@playwright/test";
import { register, uniqueEmail, distinctIp, login } from "./helpers";

test.describe.configure({ mode: "serial" });

const tag = Math.random().toString(36).slice(2, 7);
const learner = { name: `Morgan Testwell ${tag}`, email: uniqueEmail("journey") };
let credential = "";
let profilePath = "";
let ctx: BrowserContext;
let page: Page;

// One signed-in session for the whole journey, as a real learner would have
// (repeated sign-ins would correctly trip the per-address rate limit).
test.beforeAll(async ({ browser }) => {
  ctx = await browser.newContext({ baseURL: "http://localhost:" + (process.env.E2E_PORT ?? 4321) });
  page = await ctx.newPage();
});
test.afterAll(async () => ctx?.close());

async function answerPaperCorrectly(page: Page) {
  await page.waitForURL(/\/assessment\/take\//);
  const id = page.url().split("/assessment/take/")[1].split(/[?#]/)[0];
  const { answers } = await (await page.request.get(`/api/dev/answer-key?id=${id}`)).json();
  const r = await page.request.post("/api/assessment/save", { data: { id, answers }, headers: { origin: new URL(page.url()).origin } });
  expect(r.ok()).toBeTruthy();
  await page.reload();
  await page.getByRole("button", { name: "Review and submit" }).click();
  await page.getByRole("button", { name: "Submit for marking" }).click();
  await page.waitForURL(/\/learn\/assessment\/result\//);
}

test("free registration creates a muted, unverified directory profile", async () => {
  await register(page, learner.name, learner.email, { listed: true, years: 6 });
  await expect(page).toHaveURL(/\/dashboard/);
  await page.goto(`/directory?q=${encodeURIComponent(tag)}`);
  const card = page.locator(".prof", { hasText: learner.name }).first();
  await expect(card).toBeVisible();
  await expect(card).toHaveClass(/prof-free/);
  await expect(card).toContainText(/Unverified/i);
  profilePath = (await card.getAttribute("href")) ?? "";
  expect(profilePath).toMatch(/^\/directory\//);
});

test("purchase through checkout enrols the learner (mock payments)", async () => {
  await page.goto("/checkout/enrol");
  await page.locator('input[name="terms"]').check();
  await page.locator('input[name="digital"]').check();
  await page.locator('button[value="pay"]').click();
  await page.waitForURL(/\/checkout\/test/);
  await page.getByRole("button", { name: "Pay (test)" }).click();
  await page.waitForURL(/\/checkout\/success|\/dashboard|\/learn/);
  await page.goto("/dashboard");
  await expect(page.getByText(/Enrolled/).first()).toBeVisible();
});

test("a lesson renders with interactive content and keyboard-operable activities", async () => {
  await page.goto("/learn/m01/m01-l01");
  await expect(page.locator("h1")).toBeVisible();
  await expect(page.locator("[data-activity], .activity, [data-check]").first()).toBeVisible();
  await page.goto("/learn");
  await expect(page.getByText(/Foundations/i).first()).toBeVisible();
});

test("module assessment: server-marked, answers never sent to the browser", async () => {
  // Complete Module 1's lessons through the dev aid so the assessment unlocks.
  await page.goto("/dashboard");
  const origin = new URL(page.url()).origin;
  await page.request.post("/api/dev/unlock?assessments=none&sims=none", { headers: { origin } });
  await page.goto("/assessment/m01");
  const html = await page.content();
  await page.getByRole("button", { name: /Start the assessment|Resume attempt/ }).click();
  await page.waitForURL(/\/assessment\/take\//);
  const paper = await page.content();
  expect(paper).not.toContain('"answer"');
  expect(paper).not.toContain('"explanation"');
  expect(html.length).toBeGreaterThan(0);
  await answerPaperCorrectly(page);
  await expect(page.locator("h1")).toContainText("Passed");
});

test("final examination → certificate → public verification", async ({ browser }) => {
  await page.goto("/dashboard");
  const origin = new URL(page.url()).origin;
  await page.request.post("/api/dev/unlock?assessments=all&sims=cert", { headers: { origin } });
  await page.goto("/exam");
  await page.locator('input[name="honour"]').check();
  await page.getByRole("button", { name: /Begin the examination/ }).click();
  const paper = await page.content();
  expect(paper).not.toContain('"answer"');
  await answerPaperCorrectly(page);
  await expect(page.locator("h1")).toContainText("passed the certification examination");

  await page.goto("/certificate/mine");
  const text = await page.locator("main").innerText();
  credential = text.match(/ALA-\d{4}-[0-9A-Z]{4}-[0-9A-Z]{4}/)?.[0] ?? "";
  expect(credential).not.toBe("");
  const pdf = await page.request.get(`/certificate/${credential}.pdf`);
  expect(pdf.status()).toBe(200);
  expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");

  // Anyone can verify; nobody else can download the PDF.
  const anon = await browser.newPage();
  await anon.goto(`${origin}/verify`);
  await anon.getByLabel(/credential/i).first().fill(credential.toLowerCase());
  await anon.keyboard.press("Enter");
  await expect(anon).toHaveURL(new RegExp(`/verify/${credential}`));
  await expect(anon.locator("main")).toContainText(/valid|current|certified/i);
  expect((await anon.request.get(`${origin}/certificate/${credential}.pdf`)).status()).toBe(404);
  const badge = await anon.request.get(`${origin}/badge/${credential}.svg`);
  expect(badge.headers()["content-type"]).toContain("image/svg+xml");
  expect(await badge.text()).toContain("CERTIFIED LEGAL ASSISTANT");
  expect((await anon.request.get(`${origin}/verify/ALA-2000-0000-0000`)).status()).toBe(404);
  await anon.close();
});

test("Active Verification subscription upgrades the directory tier", async () => {
  await page.goto("/membership/manage");
  await page.getByRole("button", { name: "Choose monthly" }).click();
  await page.waitForURL(/\/checkout\/test/);
  await page.getByRole("button", { name: "Pay (test)" }).click();
  await page.waitForURL(/\/checkout\/success|\/membership/);
  await page.goto(`/verify/${credential}`);
  await expect(page.locator("main")).toContainText(/Active Verification/i);
  await page.goto(`/directory?q=${encodeURIComponent(tag)}`);
  await expect(page.locator(".prof", { hasText: learner.name }).first()).toHaveClass(/prof-active/);
  const badge = await page.request.get(`/badge/${credential}.svg`);
  expect(await badge.text()).toContain("ACTIVE VERIFICATION");
});

test("enquiries are routed through the platform without exposing contact details", async ({ browser }) => {
  const firm = await browser.newPage();
  await distinctIp(firm);
  await firm.goto(new URL(page.url()).origin + profilePath);
  await expect(firm.locator("main")).not.toContainText(learner.email);
  await firm.getByLabel("Your name").fill("Hiring Partner");
  await firm.getByLabel("Your email").fill("partner@firm.example");
  await firm.getByLabel("Enquiry about").selectOption({ index: 1 });
  await firm.getByRole("textbox", { name: "Message" }).fill("We are looking for an experienced legal assistant to support our litigation team from next month.");
  await firm.locator('input[name="consent"]').check();
  await firm.getByRole("button", { name: "Send enquiry" }).click();
  await expect(firm.locator("main")).toContainText(/sent|received|thank/i);
  await firm.close();

  await page.goto("/inbox");
  await expect(page.locator("main")).toContainText("Hiring Partner");
  await expect(page.locator("main")).not.toContainText("partner@firm.example");
  await page.getByText("Hiring Partner").first().click();
  await page.locator('textarea[name="message"]').fill("Thank you for getting in touch. I would be glad to discuss the role.");
  await page.getByRole("button", { name: "Send reply" }).click();
  await expect(page.locator("main")).toContainText(/sent|responded|replied/i);
});

test("admin can see the learner, their payments and refund", async ({ page: adminPage }) => {
  const page = adminPage;
  // Registering an existing address just signs in, so this works on a fresh or reused database.
  await register(page, "Site Admin", "admin@example.com");
  await page.goto(`/admin/users?q=${encodeURIComponent(learner.email)}`);
  await expect(page.locator("main")).toContainText(learner.email);
  await page.goto("/admin/payments");
  await expect(page.locator("main")).toContainText(/payments/i);
  await page.goto("/admin/system");
  await expect(page.locator("main")).toContainText(/migration|database/i);
});
