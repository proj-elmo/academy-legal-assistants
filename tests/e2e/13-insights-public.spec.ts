import { test, expect, type Page } from "@playwright/test";
import { distinctIp, uniqueEmail } from "./helpers";

/**
 * ALA Insights, public side: front page, library (filters, search, pagination), article templates,
 * previews, redirects, server-marked exercises, feeds and the ALA Briefing double opt-in.
 * Fixtures come from /api/dev/insights-seed (dev only); every fixture slug starts with "e2e-".
 */

const GUIDE = "e2e-how-to-become-a-legal-assistant";
const INTERACTIVE = "e2e-handling-a-confidential-call";
const PREVIEW_TOKEN = "e2e-preview-token-0123456789";
const BASE = `http://localhost:${process.env.E2E_PORT ?? 4321}`;

async function seed(page: Page, action = "seed") {
  await distinctIp(page);
  for (let attempt = 0; attempt < 4; attempt++) {
    const r = await page.request.post(`${BASE}/api/dev/insights-seed?action=${action}`, { headers: { origin: BASE } }).catch(() => null);
    if (r?.ok()) return r.json();
    await page.waitForTimeout(500 * (attempt + 1)); // the local D1 is shared: retry on SQLITE_BUSY
  }
  throw new Error(`insights seed (${action}) failed`);
}

test.describe.configure({ mode: "serial" });

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  await seed(page, "seed");
  await seed(page, "bulk");
  await page.close();
});

test("front page renders the masthead, featured story, sections and briefing", async ({ page }) => {
  await distinctIp(page);
  const r = await page.goto("/insights");
  expect(r?.status()).toBe(200);
  await expect(page.locator("h1")).toHaveText(/ALA\s*Insights/);
  await expect(page.locator(".ins-lead, .ins-lg").first()).toBeVisible();
  await expect(page.getByText("Editor's picks").first()).toBeVisible();
  await expect(page.locator("[data-library]")).toBeVisible();
  await expect(page.locator("[data-briefing-form]").first()).toBeVisible();
  // The showcase exercise is in the page without its answer or feedback.
  const html = await page.content();
  expect(html).not.toContain("Right: confirm identity first");
  expect(html).not.toContain('"answer"');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /\/insights$/);
  await expect(page.locator('link[rel="alternate"][type="application/rss+xml"]')).toHaveCount(1);
});

test("library filters update the URL live and work without JavaScript", async ({ page }) => {
  await distinctIp(page);
  await page.goto("/insights#library");
  await page.locator('#library input[name="tag"][value="e2e-confidentiality"]').check({ force: true });
  await expect(page).toHaveURL(/[?&]tag=e2e-confidentiality/);
  await expect(page.locator("[data-lib-count]")).toContainText("1 article");
  await expect(page.locator(".ins-row").first()).toContainText("Handling a confidential call");

  await page.locator("#lib-cat").selectOption("careers");
  await expect(page).toHaveURL(/category=careers/);

  // The same URL served directly (no JS): filtered, noindex,follow, canonical to /insights.
  const ctx = await page.context().browser()!.newContext({ javaScriptEnabled: false });
  const p2 = await ctx.newPage();
  await distinctIp(p2);
  await p2.goto("/insights?tag=e2e-file-management&sort=oldest");
  await expect(p2.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex,\s*follow/);
  await expect(p2.locator('link[rel="canonical"]')).toHaveAttribute("href", /\/insights$/);
  await expect(p2.locator(".ins-chip").first()).toBeVisible();
  // Plain GET form: choose a category and submit.
  await p2.locator("#lib-cat").selectOption("practical-skills");
  await p2.locator("[data-lib-apply]").click();
  await expect(p2).toHaveURL(/category=practical-skills/);
  await ctx.close();
});

test("search finds articles by text and via the API", async ({ page }) => {
  await distinctIp(page);
  await page.goto("/insights?q=confidential+call");
  await expect(page.locator(".ins-row").first()).toContainText("Handling a confidential call");
  const api = await page.request.get("/api/insights/search?q=hearing+date");
  expect(api.ok()).toBeTruthy();
  const j = await api.json();
  expect(j.items.some((i: any) => i.slug === INTERACTIVE)).toBeTruthy();
  expect(j.sort).toBe("relevance");
  expect(JSON.stringify(j)).not.toContain("Right: confirm identity first");

  // Live search box.
  await page.goto("/insights#library");
  await page.locator("#lib-q").fill("research report");
  await expect(page).toHaveURL(/q=research/);
  await expect(page.locator(".ins-row").first()).toContainText("file review");
});

test("pagination uses crawlable ?page= links", async ({ page }) => {
  await distinctIp(page);
  await page.goto("/insights?sort=oldest");
  const next = page.locator('a[rel="next"]').first();
  await expect(next).toHaveAttribute("href", /page=2/);
  const r = await page.request.get("/insights?page=2");
  expect(r.status()).toBe(200);
  const html = await r.text();
  expect(html).toMatch(/<link rel="canonical" href="[^"]*\/insights\?page=2"/);
  expect(html).not.toMatch(/name="robots" content="noindex/);
  expect((await page.request.get("/insights?page=400")).status()).toBe(404);
});

test("article page: TOC, JSON-LD, canonical, update history and CTA", async ({ page }) => {
  await distinctIp(page);
  const r = await page.goto(`/insights/${GUIDE}`);
  expect(r?.status()).toBe(200);
  await expect(page.locator("h1")).toContainText("How to become a legal assistant");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", new RegExp(`/insights/${GUIDE}$`));
  await expect(page.locator('meta[property="og:type"]')).toHaveAttribute("content", "article");
  const toc = page.locator("nav[data-toc]").first();
  await expect(toc.locator("a").first()).toHaveAttribute("href", /^#/);
  const ld = await page.locator('script[type="application/ld+json"]').allTextContents();
  const types = ld.flatMap((t) => { const v = JSON.parse(t); return (Array.isArray(v) ? v : v["@graph"] ?? [v]).map((x: any) => x["@type"]); });
  expect(types).toContain("Article");
  expect(types).toContain("BreadcrumbList");
  await expect(page.getByText(/Updated \d{1,2} \w+ \d{4}/).first()).toBeVisible();
  const hist = page.getByTestId("update-history");
  await expect(hist).toContainText("Added a section on routes into the role");
  expect(await page.content()).not.toContain("Pre-publication draft note");
  await expect(page.locator(".ins-related").first()).toBeVisible();
  await expect(page.getByText("Academy of Legal Assistants Editorial Team").first()).toBeVisible();
});

test("preview shows the bar and noindex; drafts 404 without the token", async ({ page }) => {
  await distinctIp(page);
  const r = await page.goto(`/insights/e2e-draft-preview?preview=${PREVIEW_TOKEN}`);
  expect(r?.status()).toBe(200);
  await expect(page.getByTestId("preview-bar")).toBeVisible();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  expect(r?.headers()["x-robots-tag"]).toContain("noindex");
  expect((await page.request.get("/insights/e2e-draft-preview")).status()).toBe(404);
  expect((await page.request.get("/insights/e2e-draft-preview?preview=wrong-token")).status()).toBe(404);
});

test("unknown slugs 404 and old slugs 301 to the canonical URL", async ({ page }) => {
  await distinctIp(page);
  expect((await page.request.get("/insights/e2e-no-such-article")).status()).toBe(404);
  const r = await page.request.get("/insights/e2e-old-guide-slug", { maxRedirects: 0 });
  expect(r.status()).toBe(301);
  expect(r.headers()["location"]).toMatch(new RegExp(`/insights/${GUIDE}$`));
});

test("exercises are marked on the server; the page never carries the answer", async ({ page }) => {
  await distinctIp(page);
  const r = await page.goto(`/insights/${INTERACTIVE}`);
  const html = await r!.text();
  for (const secret of ["Right: confirm identity first", "The client's name is misspelt", "Names and dates are the two most common", "Conflicts and identity come before", '"answer"', '"issues"']) {
    expect(html).not.toContain(secret);
  }
  const ex = page.locator('[data-exercise="e2e-confidential-call"]');
  await ex.locator('.ex-opt[data-opt="a"]').click();
  await ex.locator("[data-ex-submit]").click();
  await expect(ex.locator("[data-ex-result]")).toContainText("confidential until you know who");
  await expect(ex.locator("[data-ex-reset]")).toBeVisible();

  // Direct API: correct answer scores, cross-origin is refused, unknown exercises 404.
  const origin = new URL(page.url()).origin;
  const ok = await page.request.post("/api/insights/exercise", { data: { id: "e2e-confidential-call", response: { choice: "b" } }, headers: { origin } });
  const j = await ok.json();
  expect(j.result.score).toBe(1);
  expect(j.result.max).toBe(1);
  const doc = await page.request.post("/api/insights/exercise", { data: { id: "e2e-letter-check", response: { lines: ["l2", "l3"] } }, headers: { origin } });
  expect((await doc.json()).result.max).toBeGreaterThan(0);
  expect((await page.request.post("/api/insights/exercise", { data: { id: "e2e-confidential-call", response: { choice: "b" } }, headers: { origin: "https://evil.example" } })).status()).toBe(403);
  expect((await page.request.post("/api/insights/exercise", { data: { id: "e2e-nope", response: {} }, headers: { origin } })).status()).toBe(404);
});

test("RSS feed and sitemap are valid XML listing live articles only", async ({ page }) => {
  await distinctIp(page);
  const rss = await page.request.get("/insights/rss.xml");
  expect(rss.status()).toBe(200);
  expect(rss.headers()["content-type"]).toMatch(/xml/);
  const rssText = await rss.text();
  const sm = await page.request.get("/sitemap-insights.xml");
  expect(sm.status()).toBe(200);
  const smText = await sm.text();
  await page.goto("/insights");
  const parsed = await page.evaluate(([a, b]) => {
    const p = new DOMParser();
    const r = p.parseFromString(a, "application/xml"), s = p.parseFromString(b, "application/xml");
    return {
      rssError: !!r.querySelector("parsererror"), smError: !!s.querySelector("parsererror"),
      items: [...r.querySelectorAll("item > link")].map((n) => n.textContent ?? ""),
      locs: [...s.getElementsByTagName("loc")].map((n) => n.textContent ?? ""),
    };
  }, [rssText, smText]);
  expect(parsed.rssError).toBeFalsy();
  expect(parsed.smError).toBeFalsy();
  expect(parsed.items.some((u) => u.endsWith(`/insights/${GUIDE}`))).toBeTruthy();
  expect(parsed.locs.some((u) => u.endsWith(`/insights/${GUIDE}`))).toBeTruthy();
  expect(parsed.locs.some((u) => u.includes("e2e-draft-preview"))).toBeFalsy();
  expect(parsed.items.some((u) => u.includes("e2e-draft-preview"))).toBeFalsy();
  const robots = await (await page.request.get("/robots.txt")).text();
  expect(robots).toContain("sitemap-insights.xml");
});

test("ALA Briefing: subscribe, confirm by email link, unsubscribe", async ({ page }) => {
  await distinctIp(page);
  const email = uniqueEmail("briefing");
  await page.goto("/insights/briefing");
  const form = page.locator("#briefing-form");
  await form.locator('input[type="email"]').fill(email);
  // Consent is required.
  await form.getByRole("button", { name: "Subscribe" }).click();
  await expect(form.locator("[data-briefing-status]")).toContainText("Tick the box");
  await form.locator('input[name="consent"]').check();
  await form.getByRole("button", { name: "Subscribe" }).click();
  await expect(form.locator("[data-briefing-status]")).toContainText(/Check your inbox/i);

  // The response is the same for an address that is already subscribed (no enumeration).
  const origin = new URL(page.url()).origin;
  const again = await page.request.post("/api/newsletter/subscribe", { data: { email, consent: "yes", source: "test" }, headers: { origin } });
  expect(again.ok()).toBeTruthy();

  const link = await (await page.request.get(`/api/dev/last-link?to=${encodeURIComponent(email)}`)).json();
  expect(link.url).toContain("/insights/briefing/confirm?token=");
  const u = new URL(link.url);
  await page.goto(u.pathname + u.search);
  await page.getByTestId("confirm-briefing").click();
  await expect(page.getByTestId("briefing-confirmed")).toBeVisible();

  await page.getByTestId("manage-link").click();
  await expect(page.getByTestId("briefing-status")).toHaveText("Subscribed");
  await page.getByTestId("unsubscribe-briefing").click();
  await expect(page.getByTestId("briefing-unsubscribed")).toBeVisible();
  await expect(page.getByTestId("briefing-status")).toHaveText("Unsubscribed");
});
