import { expect, type Page, type APIRequestContext } from "@playwright/test";

export const uniqueEmail = (tag: string) => `${tag}.${Date.now()}.${Math.floor(Math.random() * 1e4)}@example.com`;

/** Register through the real form, then follow the magic link from the dev outbox. */
/** Each journey looks like a distinct client so per-IP rate limits behave as in production. */
export async function distinctIp(page: Page) {
  await page.context().setExtraHTTPHeaders({ "cf-connecting-ip": `10.${rnd()}.${rnd()}.${rnd()}` });
}
const rnd = () => Math.floor(Math.random() * 250) + 1;

export async function register(page: Page, name: string, email: string, opts: { listed?: boolean; years?: number } = {}) {
  await distinctIp(page);
  await page.goto("/register");
  await page.getByLabel("Full name").fill(name);
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel(/Years of experience/).fill(String(opts.years ?? 4));
  if (opts.listed === false) await page.getByLabel(/List my basic profile/).uncheck();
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
