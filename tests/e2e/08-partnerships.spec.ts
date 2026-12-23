import { test, expect } from "@playwright/test";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { distinctIp, uniqueEmail } from "./helpers";

/**
 * /partnerships: the key sections render, the platform figures match the content registry, the
 * embedded exercise is marked by the server (no answer key in the page) and updates the
 * competency indicator, and an enquiry is stored and emailed to the contact and the admins.
 */
const J = (p: string) => JSON.parse(readFileSync(p, "utf8"));
const MD = "content/course/acla/modules";
const mods = readdirSync(MD).filter((d) => /^m\d\d$/.test(d)).sort().map((d) => {
  const m = J(`${MD}/${d}/module.json`);
  const lessons = m.lessons.filter((id: string) => existsSync(`${MD}/${d}/lessons/${id}.json`)).map((id: string) => J(`${MD}/${d}/lessons/${id}.json`));
  const q = J(`${MD}/${d}/questions.json`);
  return { lessons, qs: Array.isArray(q) ? q : q.questions };
});
const blocks = (t: string) => mods.reduce((a, x) => a + x.lessons.reduce((b: number, l: any) => b + l.blocks.filter((k: any) => k.type === t).length, 0), 0);
const expected = {
  modules: mods.length,
  lessons: mods.reduce((a, x) => a + x.lessons.length, 0),
  questions: mods.reduce((a, x) => a + x.qs.length, 0),
  simulations: readdirSync("content/simulations").filter((f) => f.endsWith(".json")).length,
  diagrams: blocks("diagram"),
  resources: readdirSync("content/resources").filter((f) => f.endsWith(".md")).length,
  cpd: (() => {
    const written = new Set(readdirSync("content/cpd/units").map((f) => f.replace(/\.json$/, "")));
    return J("content/cpd/catalogue.json").units.filter((u: any) => written.has(u.id)).length;
  })(),
};
const lesson = J("content/free/first-day.json");

test("partnerships page: sections, real figures, server-marked demo, no answer keys", async ({ page }) => {
  await distinctIp(page);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto("/partnerships");

  await expect(page.getByRole("heading", { level: 1, name: /Offer your audience ALA certification/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /View partnership arrangements/ })).toHaveAttribute("href", "#models");
  await expect(page.getByRole("link", { name: "Try the free lesson" }).first()).toHaveAttribute("href", "/first-day");
  for (const h of [/How educational delivery\s*is managed/, /^Partnership arrangements$/, /Discuss a partnership\s*with the Academy/, /A credential employers/, /Annual CPD\s*after certification/]) {
    await expect(page.getByRole("heading", { name: h })).toBeVisible();
  }
  await expect(page.getByText(/not a regulated qualification, it is not government-recognised or externally accredited/)).toBeVisible();

  // Figures are real counts (present in the HTML as final values, also for no-JS and SEO).
  for (const [k, v] of Object.entries(expected)) {
    const n = page.getByTestId(`stat-${k}`).locator("[data-count]");
    await expect(n).toHaveAttribute("data-count", String(v));
    await expect(n).toHaveText(v.toLocaleString("en-GB"), { timeout: 15_000 });
  }

  // No answer keys or explanations in the page: the exercise is marked on the server.
  const html = await page.content();
  const e4 = lesson.exercises.inbox.items.find((i: any) => i.id === "e4");
  const secrets: string[] = [
    e4.explain,
    ...["c1", "c3"].flatMap((n) => lesson.exercises.call.nodes[n].choices.map((c: any) => c.feedback)),
    ...lesson.exercises.document.errors.flatMap((e: any) => [e.explain]),
  ];
  for (const s of secrets) expect(html.includes(s.slice(0, 60)), `leaked: ${s.slice(0, 60)}`).toBe(false);
  expect(html).not.toMatch(/"key"\s*:|"score"\s*:\s*\d|"feedback"\s*:/);

  // The demonstration: choose, get feedback, see the competency indicator update.
  const demo = page.locator("[data-demo]");
  await demo.scrollIntoViewIfNeeded();
  const comp = demo.locator('[data-comp="inbox"] [data-v]');
  await expect(comp).toHaveText("Not yet assessed");
  await demo.locator('[data-step="inbox"] [data-choice="report"]').click();
  await expect(demo.locator('[data-step="inbox"] [data-fb]')).toContainText(e4.explain.slice(0, 40));
  await expect(demo.locator('[data-step="inbox"] [data-fb]')).toContainText("Well judged");
  await expect(comp).toHaveText("100%");
  await expect(demo.locator("[data-overall]")).toHaveText("100%");
  await demo.locator('[data-step="inbox"] [data-next]').click();
  await demo.locator('[data-step="call"] [data-choice="a"]').click();
  await expect(demo.locator('[data-step="call"] [data-fb]')).toContainText("Not the best course");
  await expect(demo.locator('[data-comp="call"] [data-v]')).toHaveText("0%");
  await expect(demo.locator("[data-overall]")).toHaveText("50%");
  await demo.locator('[data-step="call"] [data-next]').click();
  await demo.locator('[data-step="after"] [data-choice="b"]').click();
  await expect(demo.locator('[data-comp="after"] [data-v]')).toHaveText("50%");
  await demo.locator("[data-finish]").click();
  await expect(demo.locator("[data-done]")).toContainText("You scored 50%");
  await expect(demo.getByRole("link", { name: /Take the full free lesson/ })).toHaveAttribute("href", "/first-day");

  // The sequencing demo is marked on the server too.
  await page.getByRole("tab", { name: "Sequencing" }).click();
  await page.locator("[data-seq-check]").click();
  await expect(page.locator("[data-seq-result]")).toContainText(/stages in exactly the right place/);

  // Tabs in the partner showcase are keyboard operable.
  const landing = page.getByRole("tab", { name: /Co-branded landing page/ });
  await landing.focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("tab", { name: /Partner dashboard/ })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#sp-dash")).toBeVisible();
  await expect(page.locator("#sp-dash")).toContainText("Illustrative data");

  expect(errors).toEqual([]);
});

test("demo API refuses cross-origin requests and unknown choices", async ({ page, request }) => {
  await distinctIp(page);
  await page.goto("/partnerships");
  const origin = new URL(page.url()).origin;
  const cross = await request.post("/api/partners/demo", { data: { kind: "judgement", step: "inbox", choice: "report" }, headers: { origin: "https://evil.example" } });
  expect(cross.status()).toBe(403);
  const badChoice = await request.post("/api/partners/demo", { data: { kind: "judgement", step: "inbox", choice: "nope" }, headers: { origin } });
  expect(badChoice.status()).toBe(400);
});

test("partnership enquiry is validated, stored and emailed to the contact and the admins", async ({ page }) => {
  await distinctIp(page);
  await page.goto("/partnerships#enquire");
  const form = page.locator("[data-enq]");

  // Accessible validation before anything is sent.
  await form.getByRole("button", { name: /Send enquiry/ }).click();
  await expect(form.locator("[data-enq-error]")).toBeVisible();
  await expect(page.getByLabel("Organisation name")).toHaveAttribute("aria-invalid", "true");
  await expect(form.locator('[data-err="models"]')).toBeVisible();

  const email = uniqueEmail("partner");
  const org = `Test Professional Network ${Date.now()}`;
  await page.getByLabel("Organisation name").fill(org);
  await page.getByLabel(/^Website/).fill("example.org");
  await page.getByLabel("Your name", { exact: true }).fill("Alex Partner");
  await page.getByLabel(/^Job title/).fill("Head of Learning");
  await page.getByLabel("Professional email address").fill(email);
  await page.getByLabel("Type of organisation").selectOption("professional-body");
  await page.getByLabel("Approximate audience size").selectOption("1000-5000");
  await page.getByLabel("Geographic coverage").selectOption("england-wales");
  await page.getByLabel("Member benefits").check();
  await page.getByLabel("Institutional and group enrolments").check();
  await page.getByLabel(/Anything else/).fill("We would like to discuss member access for our CPD programme.");
  await form.getByRole("button", { name: /Send enquiry/ }).click();
  await expect(page.getByTestId("enquiry-success")).toBeVisible();
  await expect(page.getByTestId("enquiry-success")).toContainText("Thank you");

  // Acknowledgement to the contact.
  await page.goto(`/dev/outbox?to=${encodeURIComponent(email)}`);
  await expect(page.locator('article[data-template="partner-enquiry-ack"]')).toHaveCount(1);
  await expect(page.locator('article[data-template="partner-enquiry-ack"]')).toContainText(org);

  // Notification to the admins, linking to the enquiries queue.
  await page.goto("/dev/outbox?to=admin%40example.com");
  const admin = page.locator('article[data-template="partner-enquiry-admin"]', { hasText: org });
  await expect(admin).toHaveCount(1);
  await expect(admin).toContainText("/admin/partners/enquiries");
  await expect(admin).toContainText("Member benefits, Institutional and group enrolments");
});
