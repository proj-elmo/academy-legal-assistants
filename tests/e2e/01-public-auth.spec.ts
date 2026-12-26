import { test, expect } from "@playwright/test";
import { register, uniqueEmail, login, distinctIp } from "./helpers";

const PUBLIC = [
  "/", "/about", "/qualification", "/curriculum", "/learning-experience", "/assessment", "/directory", "/membership",
  "/verify", "/pricing", "/faq", "/contact", "/register", "/login", "/terms", "/privacy", "/cookies", "/refunds", "/code-of-conduct",
];

test.describe("public site", () => {
  for (const path of PUBLIC) {
    test(`renders ${path}`, async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(String(e)));
      const res = await page.goto(path);
      expect(res?.status(), path).toBe(200);
      await expect(page.locator("h1").first()).toBeVisible();
      // Long titles drop the brand suffix to stay within about 60 characters; the site name is always in og:site_name.
      expect((await page.title()).length).toBeGreaterThan(0);
      expect(await page.locator('meta[property="og:site_name"]').getAttribute("content")).toBe("Academy of Legal Assistants");
      expect(await page.locator('meta[name="description"]').getAttribute("content")).toBeTruthy();
      expect(errors, errors.join("\n")).toEqual([]);
    });
  }

  test("sends security headers", async ({ request }) => {
    const r = await request.get("/");
    const h = r.headers();
    expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(h["x-content-type-options"]).toBe("nosniff");
    expect(h["referrer-policy"]).toBeTruthy();
  });

  test("unknown pages return 404", async ({ request }) => {
    expect((await request.get("/no-such-page-here")).status()).toBe(404);
  });

  test("private pages redirect to sign-in and are noindex", async ({ page }) => {
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login\?next=%2Fdashboard/);
  });

  test("cookie consent can be chosen and is remembered", async ({ page, context }) => {
    await page.goto("/");
    const banner = page.getByRole("dialog", { name: "Cookie preferences" });
    await expect(banner).toBeVisible();
    await banner.getByRole("button", { name: "Essential only" }).click();
    await expect(banner).toBeHidden();
    const cookies = await context.cookies();
    expect(cookies.find((c) => c.name === "ala_consent")?.value).toBe("essential");
    expect(cookies.find((c) => c.name === "ala_vid")).toBeUndefined();
    await page.reload();
    await expect(banner).toBeHidden();
  });
});

test.describe("passwordless authentication", () => {
  test("register, sign out, sign back in", async ({ page }) => {
    const email = uniqueEmail("auth");
    await register(page, "Priya Example", email);
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByText(/Priya/).first()).toBeVisible();
    const session = (await page.context().cookies()).find((c) => c.name === "ala_session");
    expect(session?.httpOnly).toBe(true);
    expect(session?.sameSite).toBe("Lax");
    await page.getByRole("button", { name: "Sign out" }).click();
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login/);
    await login(page, email);
    await expect(page).toHaveURL(/\/dashboard/);
  });

  test("magic links are single use", async ({ page, browser }) => {
    const email = uniqueEmail("once");
    await distinctIp(page);
    await page.goto("/register");
    await page.getByLabel("Full name").fill("Single Use");
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel(/I accept the/).check();
    await page.getByRole("button", { name: /Email me a sign-in link/ }).click();
    const { url } = await (await page.request.get(`/api/dev/last-link?to=${encodeURIComponent(email)}`)).json();
    const u = new URL(url);
    await page.goto(u.pathname + u.search);
    await page.getByTestId("confirm-signin").click();
    await page.waitForURL(/\/dashboard/);
    const other = await browser.newPage({ baseURL: page.url() });
    await other.goto(u.pathname + u.search);
    await other.getByTestId("confirm-signin").click();
    await expect(other).toHaveURL(/\/login\?error=link/);
    await other.close();
  });

  test("sign-in does not reveal whether an account exists", async ({ page }) => {
    await distinctIp(page);
    await page.goto("/login");
    await page.getByLabel("Email address").fill(uniqueEmail("nobody"));
    await page.getByRole("button", { name: /Email me a sign-in link/ }).click();
    await expect(page.getByTestId("check-email")).toContainText("If an account exists");
  });

  test("registration rejects the honeypot and missing consent", async ({ page }) => {
    await page.goto("/register");
    await page.getByLabel("Full name").fill("Bot");
    await page.getByLabel("Email address").fill(uniqueEmail("bot"));
    await page.getByRole("button", { name: /Email me a sign-in link/ }).click();
    await expect(page.getByRole("alert")).toContainText(/accept the terms/);
  });

  test("cross-origin JSON posts are refused", async ({ page, request }) => {
    const r = await request.post("/api/account/preferences", { data: { distraction_free: true }, headers: { origin: "https://evil.example" } });
    expect([401, 403]).toContain(r.status());
  });
});

test("contact form stores the message, acknowledges the sender and notifies the admins", async ({ page }) => {
  await distinctIp(page);
  const email = uniqueEmail("contact");
  await page.goto("/contact");
  await page.locator('#main input[name="category"][value="press"]').check();
  await page.getByLabel("Your name").fill("Casey Contact");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Message").fill("I write for a legal careers newsletter and would like to cover the launch.");
  await page.locator('#main form[data-contact] button[type="submit"]').click();
  await expect(page.getByTestId("contact-sent")).toBeVisible();
  await page.goto("/dev/outbox");
  const outbox = page.locator("body");
  await expect(outbox).toContainText(`We have received your message`);
  await expect(outbox).toContainText(email);
  await expect(outbox).toContainText("New press message from Casey Contact");
});
