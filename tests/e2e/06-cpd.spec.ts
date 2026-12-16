/**
 * Annual CPD and certification maintenance, end to end:
 * certified member with membership → CPD unit (content, checks) → server-marked CPD assessment →
 * completion recorded (1 of 4) → requirement met → period end renews → next period lapses
 * (badge and verification page fall back to the historical qualification) → reinstatement on a
 * real CPD pass → without a membership the library is locked.
 * Graded papers are answered via the dev-only answer key; the browser never receives answers.
 */
import { test, expect, type Page, type BrowserContext } from "@playwright/test";
import { readFileSync } from "node:fs";
import { register, uniqueEmail } from "./helpers";

test.describe.configure({ mode: "serial" });

const tag = Math.random().toString(36).slice(2, 7);
const member = { name: `Casey Cpdtest ${tag}`, email: uniqueEmail("cpd") };
let ctx: BrowserContext;
let page: Page;
let credential = "";
let firstUnit = "";

test.beforeAll(async ({ browser }) => {
  ctx = await browser.newContext({ baseURL: "http://localhost:" + (process.env.E2E_PORT ?? 4321) });
  page = await ctx.newPage();
});
test.afterAll(async () => ctx?.close());

const origin = () => new URL(page.url()).origin;
const dev = async (path: string) => {
  const r = await page.request.post(path, { headers: { origin: origin() } });
  expect(r.ok(), await r.text()).toBeTruthy();
  return r.json();
};
const unitFile = (id: string) => JSON.parse(readFileSync(`content/cpd/units/${id}.json`, "utf8")) as { questions: { id: string; stem: string }[]; blocks: { type: string; question?: { id: string } }[] };

async function takeCpdAssessment(unitId: string) {
  await page.goto(`/cpd/${unitId}`);
  await page.getByRole("button", { name: /Take the assessment|Retake the assessment|Retake for practice|Resume the assessment/ }).click();
  await page.waitForURL(/\/assessment\/take\//);
  const html = await page.content();
  expect(html).not.toContain('"answer"');
  expect(html).not.toContain('"explanation"');
  const id = page.url().split("/assessment/take/")[1].split(/[?#]/)[0];
  const { answers } = await (await page.request.get(`/api/dev/answer-key?id=${id}`)).json();
  const r = await page.request.post("/api/assessment/save", { data: { id, answers }, headers: { origin: origin() } });
  expect(r.ok()).toBeTruthy();
  await page.reload();
  await page.getByRole("button", { name: "Review and submit" }).click();
  await page.getByRole("button", { name: "Submit for marking" }).click();
  await page.waitForURL(/\/cpd\/result\//);
}

test("a certified member with a membership sees the CPD dashboard", async () => {
  await register(page, member.name, member.email, { listed: false });
  const j = await dev("/api/dev/certify?membership=1");
  credential = j.credential;
  expect(j.tier).toBe("active");
  await page.goto("/cpd");
  await expect(page.locator("h1")).toContainText("Your annual CPD");
  await expect(page.getByTestId("cpd-state")).toContainText(/Due by/);
  await expect(page.locator("[data-cpd-status]")).toHaveAttribute("data-cpd-done", "0");
  const first = page.locator("li[data-unit]").first();
  firstUnit = (await first.getAttribute("data-unit")) ?? "";
  expect(firstUnit).toMatch(/^cpd-\d{3}$/);
  // Category filter and search work client-side.
  await page.getByLabel("Search units").fill("zzzz-no-such-unit");
  await expect(page.locator("[data-cpd-none]")).toBeVisible();
  await page.getByLabel("Search units").fill("");
  await expect(page.locator("li[data-unit]").first()).toBeVisible();
});

test("a unit page shows the content but never the assessment bank", async () => {
  await page.goto(`/cpd/${firstUnit}`);
  await expect(page.getByRole("heading", { name: "Learning objectives" })).toBeVisible();
  await expect(page.locator(".lb").first()).toBeVisible();
  const html = await page.content();
  const unit = unitFile(firstUnit);
  for (const q of unit.questions) expect(html).not.toContain(q.id);
  expect(html).not.toContain('"answer"');
  // Inline checks are marked on the server; assessment-bank questions are refused there.
  const check = unit.blocks.find((b) => b.type === "check")?.question?.id;
  if (check) {
    const r = await page.request.post("/api/learn/check", { data: { lesson: firstUnit, question: check, response: ["a"] }, headers: { origin: origin() } });
    expect(r.ok()).toBeTruthy();
  }
  const leak = await page.request.post("/api/learn/check", { data: { lesson: firstUnit, question: unit.questions[0].id, response: ["a"] }, headers: { origin: origin() } });
  expect(leak.ok()).toBeFalsy();
});

test("passing a CPD assessment records a completion (1 of 4)", async () => {
  await takeCpdAssessment(firstUnit);
  await expect(page.locator("h1")).toContainText("Unit passed");
  await expect(page.getByTestId("cpd-recorded")).toContainText("1 of 4");
  await expect(page.locator(".as-review")).toContainText("Explanation");
  await page.goto("/cpd");
  await expect(page.locator("[data-cpd-status]")).toHaveAttribute("data-cpd-done", "1");
  await expect(page.locator(`tr[data-completion="${firstUnit}"]`)).toBeVisible();
  await page.goto("/cpd/record");
  await expect(page.locator("main")).toContainText(firstUnit);
  const csv = await page.request.get("/cpd/record.csv");
  expect(csv.headers()["content-type"]).toContain("text/csv");
  expect(await csv.text()).toContain(firstUnit);
});

test("four units meet the requirement; the period end renews the certification", async () => {
  const j = await dev("/api/dev/cpd?action=pass&n=3");
  expect(j.status.completed).toBe(4);
  await page.goto("/cpd");
  await expect(page.getByTestId("cpd-state")).toContainText("Requirement met");
  const end = await dev("/api/dev/cpd?action=end");
  expect(end.detail.actions).toContain("renewed");
  expect(end.status.tier).toBe("active");
  expect(end.status.completed).toBe(0);
  await page.goto("/cpd");
  await expect(page.locator(".cpd-timeline")).toContainText("Renewed through annual CPD");
  await page.goto(`/verify/${credential}`);
  await expect(page.locator("h1")).toContainText("Active ALA Certified — valid until");
  expect(await (await page.request.get(`/badge/${credential}.svg`)).text()).toContain("ACTIVE ALA CERTIFIED");
});

test("passing a unit again in a later period does not count", async () => {
  await takeCpdAssessment(firstUnit);
  await expect(page.locator("main")).toContainText("does not count again");
  const j = await dev("/api/dev/cpd?action=run");
  expect(j.status.completed).toBe(0);
});

test("an unmet period lapses: badge and verification fall back to the earned qualification", async () => {
  const end = await dev("/api/dev/cpd?action=end");
  expect(end.detail.actions).toContain("lapsed");
  expect(end.status.tier).toBe("certified");
  await page.goto("/cpd");
  await expect(page.getByTestId("cpd-state")).toContainText("Lapsed");
  await page.goto(`/verify/${credential}`);
  await expect(page.locator("h1")).toContainText(/ALA Certified \(earned \d{4}\) — certification not currently active/);
  await expect(page.locator(".verify-history")).toContainText("Lapsed");
  const badge = await (await page.request.get(`/badge/${credential}.svg`)).text();
  expect(badge).toContain("CERTIFIED LEGAL ASSISTANT");
  expect(badge).not.toContain("ACTIVE ALA CERTIFIED");
});

test("passing the required units while lapsed reinstates the certification", async () => {
  const j = await dev("/api/dev/cpd?action=pass&n=3");
  expect(j.status.cpdState).toBe("lapsed");
  const used = new Set<string>(j.detail.passed);
  await page.goto("/cpd");
  // Each unit counts once, so reinstatement needs a unit never passed before.
  const ids = await page.locator('li[data-unit][data-state="todo"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-unit") ?? ""));
  const next = ids.find((id) => !used.has(id))!;
  expect(next).toBeTruthy();
  await takeCpdAssessment(next);
  await expect(page.getByTestId("cpd-recorded")).toContainText("reinstated");
  await page.goto(`/verify/${credential}`);
  await expect(page.locator("h1")).toContainText("Active ALA Certified");
  await expect(page.locator(".verify-history")).toContainText("Reinstated");
});

test("without a membership the library is locked and assessments refused", async () => {
  await dev("/api/dev/cpd?action=membership&on=0");
  await page.goto("/cpd");
  await expect(page.locator(".cpd-unit.is-locked").first()).toBeVisible();
  await expect(page.locator("main")).toContainText(/membership/i);
  await page.goto(`/cpd/${firstUnit}`);
  await expect(page.getByTestId("cpd-locked")).toBeVisible();
  await expect(page.locator(".lb")).toHaveCount(0);
  const r = await page.request.post("/api/assessment/start", { data: { kind: "cpd", ref: firstUnit }, headers: { origin: origin(), "content-type": "application/json" } });
  expect(r.status()).toBe(403);
  const html = await page.content();
  for (const q of unitFile(firstUnit).questions) expect(html).not.toContain(q.stem.slice(0, 40));
  // Without membership, Active status goes too (the qualification remains).
  expect(await (await page.request.get(`/badge/${credential}.svg`)).text()).toContain("CERTIFIED LEGAL ASSISTANT");
});
