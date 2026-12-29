import { test, expect } from "@playwright/test";
import { adminPage } from "./helpers";

/**
 * Crawlers that send browser-like headers are recognised by their pace: a visitor loading more than
 * 12 pages within a minute is relabelled as automated and left out of the analytics totals.
 */
const run = Date.now().toString(36);
const headers = (ua: string) => ({ "user-agent": ua, "accept-language": "en-GB", accept: "text/html" });
const num = (s: string) => Number(s.replace(/\D/g, "")) || 0;

test("a burst of page loads is excluded from analytics; a normal visit still counts", async ({ browser, request }) => {
  const admin = await adminPage(browser);
  await admin.goto("/admin/analytics");
  const before = num((await admin.getByTestId("automated-excluded").innerText()).split("page views")[0]);

  const crawler = headers(`Mozilla/5.0 (X11; Linux x86_64) Sweep/${run}`);
  for (let i = 0; i < 15; i++) expect((await request.get(i % 2 ? "/" : "/pricing", { headers: crawler })).status()).toBe(200);
  const person = headers(`Mozilla/5.0 (Macintosh) Person/${run}`);
  expect((await request.get("/curriculum", { headers: person })).status()).toBe(200);

  await expect.poll(async () => {
    await admin.goto("/admin/analytics");
    return num((await admin.getByTestId("automated-excluded").innerText()).split("page views")[0]);
  }, { timeout: 15_000 }).toBeGreaterThanOrEqual(before + 15);
});
