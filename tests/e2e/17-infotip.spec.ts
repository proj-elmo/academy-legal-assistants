import { test, expect, devices } from "@playwright/test";
import { register } from "./helpers";

/** The checkout's "How active certification works" info box stays on the page. */
const vis = (p: import("@playwright/test").Page) => p.locator("#active-tip").evaluate((e) => getComputedStyle(e).visibility);

test("info box opens on hover and focus, closes on hover off and Escape (desktop)", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const page = await ctx.newPage();
  await register(page, "Tip Desktop", `tip-d-${Date.now()}@example.com`);
  await page.goto("/checkout/enrol");
  const btn = page.locator(".infotip-btn");
  await expect(btn).toHaveText(/How active certification works/);
  expect(await vis(page)).toBe("hidden");
  await btn.hover();
  await expect.poll(() => vis(page)).toBe("visible");
  await expect(btn).toHaveAttribute("aria-expanded", "true");
  await page.mouse.move(5, 5);
  await expect.poll(() => vis(page)).toBe("hidden");
  await btn.click();
  await page.mouse.move(5, 5);
  await expect.poll(() => vis(page)).toBe("hidden");
  await btn.focus();
  await page.keyboard.press("Shift+Tab"); await page.keyboard.press("Tab");
  await expect.poll(() => vis(page)).toBe("visible");
  await page.keyboard.press("Escape");
  await expect.poll(() => vis(page)).toBe("hidden");
  await expect(page.locator(".infotip-x")).toBeHidden();
  await ctx.close();
});

test("info box opens on tap and closes with the × button (touch)", async ({ browser }) => {
  const { defaultBrowserType: _, ...iphone } = devices["iPhone 13"];
  const ctx = await browser.newContext(iphone);
  const page = await ctx.newPage();
  await register(page, "Tip Mobile", `tip-m-${Date.now()}@example.com`);
  await page.goto("/checkout/enrol");
  await page.locator(".infotip-btn").scrollIntoViewIfNeeded();
  await page.locator(".infotip-btn").tap();
  await expect.poll(() => vis(page)).toBe("visible");
  await expect(page.locator(".infotip-x")).toBeVisible();
  const box = (await page.locator("#active-tip").boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  await page.screenshot({ path: test.info().outputPath("tip-mobile.png") });
  await page.locator(".infotip-x").tap();
  await expect.poll(() => vis(page)).toBe("hidden");
  await ctx.close();
});
