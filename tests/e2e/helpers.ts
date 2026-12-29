import { expect, type Browser, type Page, type APIRequestContext } from "@playwright/test";
import { existsSync, mkdirSync } from "node:fs";

const ADMIN_STATE = ".playwright-auth/admin.json";

/**
 * A signed-in admin page. The session is cached on disk between specs and runs, because the
 * per-address sign-in limit (5 an hour) would otherwise trip when the suite is run repeatedly.
 */
export async function adminPage(browser: Browser): Promise<Page> {
  if (existsSync(ADMIN_STATE)) {
    const ctx = await browser.newContext({ storageState: ADMIN_STATE });
    const page = await ctx.newPage();
    await distinctIp(page);
    const r = await page.goto("/admin");
    if (r?.ok() && new URL(page.url()).pathname.startsWith("/admin")) return page;
    await ctx.close();
  }
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  // Registering an existing address just signs in, so this works on a fresh or reused database.
  await register(page, "Site Admin", "admin@example.com");
  mkdirSync(".playwright-auth", { recursive: true });
  await ctx.storageState({ path: ADMIN_STATE });
  return page;
}

export const uniqueEmail = (tag: string) => `${tag}.${Date.now()}.${Math.floor(Math.random() * 1e4)}@example.com`;

/** Register through the real form, then follow the magic link from the dev outbox. */
/** Each journey looks like a distinct client so per-IP rate limits behave as in production. */
export async function distinctIp(page: Page) {
  await page.context().setExtraHTTPHeaders({ "cf-connecting-ip": `10.${rnd()}.${rnd()}.${rnd()}` });
}
const rnd = () => Math.floor(Math.random() * 250) + 1;

export async function register(page: Page, name: string, email: string, opts: { listed?: boolean; years?: number; marketing?: boolean } = {}) {
  await distinctIp(page);
  await page.goto("/register");
  await page.getByLabel("Full name").fill(name);
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel(/Years of experience/).fill(String(opts.years ?? 4));
  if (opts.listed === false) await page.getByLabel(/List my basic profile/).uncheck();
  if (opts.marketing) await page.getByLabel(/Email me about Academy courses and offers/).check();
  await page.getByLabel(/I accept the/).check();
  await page.getByRole("button", { name: /Email me a sign-in link/ }).click();
  await expect(page.getByTestId("check-email")).toBeVisible();
  await followLink(page, email);
}

export async function login(page: Page, email: string) {
  await distinctIp(page);
  await page.goto("/login");
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: /Email me a sign-in link/ }).click();
  await expect(page.getByTestId("check-email")).toBeVisible();
  await followLink(page, email);
}

async function followLink(page: Page, email: string) {
  const r = await page.request.get(`/api/dev/last-link?to=${encodeURIComponent(email)}`);
  const { url } = await r.json();
  expect(url).toBeTruthy();
  await page.goto(new URL(url).pathname + new URL(url).search);
  await page.getByTestId("confirm-signin").click();
  await page.waitForURL(/\/dashboard|\/learn|\/admin|\/checkout|\/profile/);
}

export async function post(page: Page, path: string, data: unknown) {
  return page.request.post(path, { data, headers: { origin: new URL(page.url()).origin } });
}

export async function noConsoleErrors(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  return errors;
}

export type { APIRequestContext };
