import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { distinctIp, uniqueEmail } from "./helpers";

/**
 * The free introductory lesson: an anonymous visitor completes the whole lesson (no answer keys in
 * the page), a reload resumes mid-lesson, results are shown, and registering from the same browser
 * claims the attempt (full results page and dashboard card).
 */
const lesson = JSON.parse(readFileSync("content/free/first-day.json", "utf8"));

async function scene(page: Page, id: string) {
  await expect(page.locator(`[data-scene="${id}"]`)).toBeVisible();
}

test("anonymous visitor completes the free lesson, then registers and keeps their results", async ({ page }) => {
  await distinctIp(page);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));

  await page.goto("/first-day");
  await expect(page.getByRole("heading", { level: 1, name: /Your First Day/ })).toBeVisible();

  // No answer keys, explanations or feedback in the page payload.
  const html = await page.content();
  const secrets: string[] = [
    ...lesson.exercises.orientation.items.map((i: any) => i.explain),
    ...lesson.exercises.inbox.items.map((i: any) => i.explain),
    ...lesson.exercises.document.errors.flatMap((e: any) => [e.label, e.explain]),
    ...Object.values(lesson.exercises.call.nodes).flatMap((n: any) => n.choices.map((c: any) => c.feedback)),
    ...lesson.exercises.quiz.items.map((q: any) => q.explain),
  ];
  for (const s of secrets) expect(html.includes(s.slice(0, 60)), `leaked: ${s.slice(0, 60)}`).toBe(false);
  expect(html).not.toMatch(/"key"\s*:/);

  await page.getByLabel(/What should we call you/).fill("Sam");
  await page.getByRole("button", { name: /Begin the lesson/ }).click();

  // 1. Orientation
  await scene(page, "orientation");
  const orient = page.locator('[data-scene="orientation"]');
  await orient.locator('.fp-chip[data-room="support"]').click();
  await expect(orient.locator('[data-room-card="support"]')).toBeVisible();
  await expect(orient.locator('[data-room-card="support"]')).toContainText("Joanna Pell");
  for (const [item, label] of [["o1", "Accounts"], ["o2", "Risk & compliance"], ["o3", "IT & records"]]) {
    await orient.locator(`[data-item="${item}"] [data-choice]`, { hasText: label }).click();
    await expect(orient.locator(`[data-item="${item}"] [data-fb]`)).toContainText("Correct");
  }
  await expect(page.locator("[data-xp]")).not.toHaveText("0");
  await orient.locator("[data-next]").click();

  // 2. Inbox — triage three, reload, check the lesson resumes, then finish.
  await scene(page, "inbox");
  const inbox = page.locator('[data-scene="inbox"]');
  const triage = async (id: string, action: string) => {
    await inbox.locator(`[data-open="${id}"]`).click();
    await inbox.locator(`#mail-${id} [data-choice="${action}"]`).click();
    await expect(inbox.locator(`#mail-${id} [data-fb]`)).toBeVisible();
  };
  await triage("e1", "alert");
  await triage("e2", "report");
  await triage("e3", "now"); // partly right
  await expect(inbox.locator("#mail-e3 [data-fb]")).toContainText("Partly correct");
  await page.reload();
  await scene(page, "inbox");
  await expect(inbox.locator("[data-triaged]")).toHaveText("3");
  await expect(inbox.locator('[data-open="e2"] [data-status]')).toContainText("Report it");
  await triage("e4", "report");
  await triage("e5", "now");
  await triage("e6", "file");
  await inbox.locator("[data-next]").click();

  // 3. Document review — flag every error.
  await scene(page, "document");
  const doc = page.locator('[data-scene="document"]');
  for (const e of lesson.exercises.document.errors) await doc.locator(`[data-seg="${e.segment}"]`).click();
  await doc.getByRole("button", { name: /Send my corrections/ }).click();
  await expect(doc.locator("[data-doc-fb]")).toContainText("You found 6 of 6 errors");
  await doc.locator("[data-next]").click();

  // 4. Phone call — the best path.
  await scene(page, "call");
  const call = page.locator('[data-scene="call"]');
  for (const pick of [/not able to discuss anyone/, /make sure Daniel Reyes knows today/, /attendance note/]) {
    const btn = call.locator(".fd-reply", { hasText: pick });
    await expect(btn).toBeVisible({ timeout: 15_000 });
    await btn.click();
  }
  await expect(call.locator("[data-call-state]")).toHaveText("Call ended", { timeout: 15_000 });
  await call.locator("[data-next]").click();

  // 5. Knowledge check.
  await scene(page, "quiz");
  const quiz = page.locator('[data-scene="quiz"]');
  const card = (id: string) => quiz.locator(`[data-item="${id}"]`);
  const check = async (id: string, last = false) => {
    await card(id).getByRole("button", { name: "Check answer" }).click();
    await expect(card(id).locator("[data-fb]")).toBeVisible();
    if (!last) await card(id).locator("[data-qnext]").click();
  };
  await card("q1").getByLabel("The conduct of litigation").check();
  await check("q1");
  for (const t of ["A client's mobile phone number", "A matter number linked", "An email address in the form"]) await card("q2").getByLabel(t, { exact: false }).check();
  await check("q2");
  await card("q3").getByLabel("False").check();
  await check("q3");
  for (const [l, r] of Object.entries(lesson.exercises.quiz.items[3].key as Record<string, string>)) await card("q4").locator(`[data-match="${l}"]`).selectOption(r);
  await check("q4");
  const target: string[] = lesson.exercises.quiz.items[4].key;
  for (let i = 0; i < target.length; i++) {
    for (let guard = 0; guard < 6; guard++) {
      const order = await card("q5").locator("[data-oid]").evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.oid));
      const at = order.indexOf(target[i]);
      if (at <= i) break;
      await card("q5").locator(`[data-oid="${target[i]}"] [data-move="-1"]`).click();
    }
  }
  await check("q5");
  await expect(card("q5").locator("[data-fb]")).toContainText("Correct");
  await card("q6").getByLabel(/Tell your supervisor straight away/).check();
  await check("q6", true);
  await quiz.locator("[data-next]").click();

  // Results.
  await scene(page, "results");
  const results = page.locator('[data-scene="results"]');
  await expect(results.locator("[data-results-greet]")).toHaveText("Lesson complete, Sam.");
  await expect(results.locator("[data-score]")).toHaveText(/9\d|100/, { timeout: 5000 });
  await expect(results.locator('[data-badge="first-day-done"]')).toHaveClass(/is-earned/);
  await expect(results.locator('[data-badge="first-day-sharp-eye"]')).toHaveClass(/is-earned/);
  await expect(results.locator("[data-radar] svg")).toBeVisible();
  await expect(results.getByText("Illustration", { exact: true })).toBeVisible();
  await expect(results.locator("[data-fd-name]").first()).toHaveText("Sam");
  await expect(results.getByRole("heading", { name: "ALA Complete" })).toBeVisible();
  await expect(results.getByText("Recommended", { exact: true })).toBeVisible();
  await results.getByLabel(/interest-free instalments/).check();
  await expect(results.locator('[data-plan-link="complete"]')).toHaveAttribute("href", /product=complete&plan=instalments/);
  // Reload: still completed.
  await page.reload();
  await scene(page, "results");

  // Register from the same browser: the attempt is claimed.
  const email = uniqueEmail("freelesson");
  await results.locator("[data-register]").click();
  await expect(page).toHaveURL(/\/register\?next=%2Ffirst-day%2Fresults|\/register\?next=\/first-day\/results/);
  await page.getByLabel("Full name").fill("Sam Tester");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel(/I accept the/).check();
  await page.getByRole("button", { name: /Email me a sign-in link/ }).click();
  await expect(page.getByTestId("check-email")).toBeVisible();
  const r = await page.request.get(`/api/dev/last-link?to=${encodeURIComponent(email)}`);
  const { url } = await r.json();
  await page.goto(new URL(url).pathname + new URL(url).search);
  await page.getByTestId("confirm-signin").click();
  await page.waitForURL(/\/first-day\/results/);
  await expect(page.getByRole("heading", { name: /here is your first day in full/ })).toBeVisible();
  await expect(page.getByText("Every answer, explained")).toBeVisible();
  await expect(page.getByText(/Added to your account/)).toBeVisible();

  await page.goto("/dashboard");
  await expect(page.getByTestId("free-lesson-card")).toBeVisible();
  await expect(page.getByTestId("free-lesson-card")).toContainText("XP saved to your account");
  await page.goto("/achievements");
  await expect(page.getByText("First day completed").first()).toBeVisible();

  expect(errors).toEqual([]);
});

test("free lesson API refuses cross-origin requests and unknown exercises", async ({ page, request }) => {
  await distinctIp(page);
  const cross = await request.post("/api/free/start", { data: {}, headers: { origin: "https://evil.example" } });
  expect(cross.status()).toBe(403);
  await page.goto("/first-day");
  const origin = new URL(page.url()).origin;
  const start = await page.request.post("/api/free/start", { data: {}, headers: { origin } });
  expect(start.ok()).toBeTruthy();
  const badEx = await page.request.post("/api/free/answer", { data: { exercise: "exam", item: "x", response: "y" }, headers: { origin } });
  expect(badEx.status()).toBe(400);
  const early = await page.request.post("/api/free/complete", { data: {}, headers: { origin } });
  expect(early.status()).toBe(409);
  const big = await page.request.post("/api/free/answer", { data: { exercise: "quiz", item: "q1", response: ["x".repeat(9000)] }, headers: { origin } });
  expect(big.status()).toBe(413);
});
