/**
 * Institutional partners, end to end:
 * organisation fixture (dev route) → co-branded page renders with ref-carrying CTAs, promo code and a
 * preview-only draft → an anonymous ?ref visit is counted → team invitation accepted as a marketer →
 * access code redeemed (enrolment granted) with and without progress sharing → aggregate progress and a
 * per-learner row only for the consenting learner → invited seat claimed → organisation data isolation
 * (404 for another organisation, pages and API) → marketer cannot open the team or groups pages.
 */
import { test, expect, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { distinctIp, register, uniqueEmail } from "./helpers";

test.describe.configure({ mode: "serial" });

// The referral recorder ignores headless/bot user agents, so journeys use an ordinary desktop UA.
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const BASE = "http://localhost:" + (process.env.E2E_PORT ?? 4321);
const tag = Math.random().toString(36).slice(2, 7);
const owner = { name: `Olive Orgowner ${tag}`, email: uniqueEmail("orgowner") };
const marketer = { name: `Mark Marketer ${tag}`, email: uniqueEmail("orgmkt") };
const sharer = { name: `Sasha Sharer ${tag}`, email: uniqueEmail("grpshare") };
const private_ = { name: `Pat Private ${tag}`, email: uniqueEmail("grppriv") };
const invitee = { name: `Ivy Invitee ${tag}`, email: uniqueEmail("grpinv") };
const otherOwner = { name: `Otto Otherorg ${tag}`, email: uniqueEmail("orgother") };

interface Org { orgId: string; slug: string; code: string; poolId: string; promoCode: string | null; draftSlug: string; previewToken: string; name: string }
let ownerPage: Page;
let org: Org;
let orgB: Org;
let accessCode = "";
const contexts: BrowserContext[] = [];

async function newPage(browser: Browser) {
  const ctx = await browser.newContext({ baseURL: BASE, userAgent: UA });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on("dialog", (d) => d.accept());
  await distinctIp(page);
  return page;
}
const origin = (p: Page) => new URL(p.url()).origin;
async function createOrg(p: Page, q = "") {
  const r = await p.request.post(`/api/dev/partner-org?action=create${q}`, { headers: { origin: origin(p) } });
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as Org;
}
/** Follow an emailed sign-in link (partner or group invitation) and confirm. */
async function followEmailLink(p: Page, email: string, template: "partner-invite" | "group-invite") {
  const r = await p.request.get(`/api/dev/partner-org?action=link&template=${template}&to=${encodeURIComponent(email)}`);
  const { url } = await r.json();
  expect(url).toBeTruthy();
  await p.goto(new URL(url).pathname + new URL(url).search);
  await p.getByTestId("confirm-signin").click();
}
const clicks = async () => {
  await ownerPage.goto(`/partner/${org.orgId}`);
  return Number(await ownerPage.getByTestId("fig-clicks").innerText());
};

test.beforeAll(async ({ browser }) => {
  ownerPage = await newPage(browser);
  await register(ownerPage, owner.name, owner.email);
  org = await createOrg(ownerPage, "&promo=1&seats=5&share=1");
});
test.afterAll(async () => { for (const c of contexts) await c.close(); });

test("organisation dashboard opens for its owner and lists the organisation", async () => {
  await ownerPage.goto("/partner");
  await expect(ownerPage.getByTestId("org-list")).toContainText(org.name);
  await ownerPage.goto(`/partner/${org.orgId}`);
  await expect(ownerPage.getByRole("heading", { level: 1 })).toHaveText(org.name);
  await expect(ownerPage.getByTestId("org-code")).toHaveText(org.code);
  for (const sub of ["links", "team", "groups", "commissions", "page"]) {
    const r = await ownerPage.goto(`/partner/${org.orgId}/${sub}`);
    expect(r?.status(), sub).toBe(200);
  }
  const csv = await ownerPage.request.get(`/partner/${org.orgId}/statement.csv`);
  expect(csv.status()).toBe(200);
  expect(await csv.text()).toContain("entry_id,date,entry_type");
});

test("co-branded page renders with ref-carrying CTAs, and an anonymous ?ref visit is counted", async ({ browser }) => {
  const before = await clicks();
  const anon = await newPage(browser);
  const r = await anon.goto(`/partners/${org.slug}?ref=${org.code}&c=spring`);
  expect(r?.status()).toBe(200);
  await expect(anon.getByRole("heading", { level: 1 })).toContainText(org.name);
  await expect(anon.getByTestId("preview-bar")).toHaveCount(0);
  await expect(anon.locator('meta[name="robots"]')).toHaveCount(0);
  // Every call to action carries the partner code and the page's campaign.
  const hrefs = await anon.locator("main a.btn").evaluateAll((els) => els.map((e) => e.getAttribute("href") ?? ""));
  expect(hrefs.length).toBeGreaterThan(3);
  for (const h of hrefs) {
    expect(h, h).toContain(`ref=${org.code}`);
    expect(h, h).toContain("c=members");
  }
  expect(hrefs.some((h) => h.startsWith("/first-day?"))).toBeTruthy();
  // Valid promotional code is shown; the page is unbranded (branding not approved), so no logo image.
  await expect(anon.getByTestId("promo")).toContainText(org.promoCode!);
  await expect(anon.locator(".pt-lockup-org img")).toHaveCount(0);
  // Prices come from settings (no hard-coded figure to compare against: just a currency amount).
  await expect(anon.getByTestId("product-certification")).toContainText("£");
  expect(await clicks()).toBe(before + 1);
});

test("draft page is only visible with its preview token, with a preview bar and noindex", async ({ browser }) => {
  const anon = await newPage(browser);
  expect((await anon.goto(`/partners/${org.draftSlug}`))?.status()).toBe(404);
  expect((await anon.goto(`/partners/${org.draftSlug}?preview=wrong-token`))?.status()).toBe(404);
  expect((await anon.goto(`/partners/${org.draftSlug}?preview=${org.previewToken}`))?.status()).toBe(200);
  await expect(anon.getByTestId("preview-bar")).toContainText("Preview — not published");
  await expect(anon.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  expect((await anon.goto("/partners/no-such-partner-page"))?.status()).toBe(404);
});

test("owner invites a marketer, who joins with the marketer role", async ({ browser }) => {
  await ownerPage.goto(`/partner/${org.orgId}/team`);
  const form = ownerPage.getByTestId("invite-form");
  await form.getByLabel("Email address").fill(marketer.email);
  await form.getByLabel(/^Name/).fill(marketer.name);
  await form.getByLabel("Role").selectOption("marketer");
  await form.getByRole("button", { name: "Send invitation" }).click();
  await expect(ownerPage.getByText(`Invitation sent to ${marketer.email}`)).toBeVisible();
  await expect(ownerPage.getByTestId("pending-invites")).toContainText(marketer.email);

  const m = await newPage(browser);
  await followEmailLink(m, marketer.email, "partner-invite");
  await m.waitForURL(new RegExp(`/partner/${org.orgId}$`));
  await expect(m.getByRole("heading", { level: 1 })).toHaveText(org.name);
  await expect(m.locator(".og-tabs")).not.toContainText("Team");
  // Marketers cannot open the team or group pages (403), but can manage links.
  expect((await m.goto(`/partner/${org.orgId}/team`))?.status()).toBe(403);
  expect((await m.goto(`/partner/${org.orgId}/groups`))?.status()).toBe(403);
  expect((await m.goto(`/partner/${org.orgId}/links`))?.status()).toBe(200);
  const denied = await m.request.post("/api/partner/team", { data: { partner: org.orgId, action: "invite", email: uniqueEmail("x"), role: "admin" }, headers: { origin: origin(m) } });
  expect(denied.status()).toBe(403);
  // A tracked link created by the marketer uses the allow-listed destination.
  await m.getByLabel("Destination").selectOption("/pricing");
  await m.getByLabel("Campaign").fill("Winter Newsletter");
  await m.getByRole("button", { name: "Create link" }).click();
  await expect(m.getByTestId("links-table")).toContainText("winter-newsletter");
  const bad = await m.request.post("/api/partner/links", { data: { partner: org.orgId, action: "create", destination: "https://evil.example/" }, headers: { origin: origin(m) } });
  expect(bad.status()).toBe(400);
});

test("access code redemption grants an enrolment; only the consenting learner appears individually", async ({ browser }) => {
  await ownerPage.goto(`/partner/${org.orgId}/groups`);
  const form = ownerPage.getByTestId("code-form");
  await form.getByLabel("Number of people").fill("2");
  await form.getByRole("button", { name: "Generate code" }).click();
  await expect(ownerPage.getByText(/Access code .* created for 2 people/)).toBeVisible();
  accessCode = await ownerPage.getByTestId("code-value").first().inputValue();
  expect(accessCode).toMatch(/^[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}$/);
  await expect(ownerPage.getByTestId("available")).toHaveText("3");

  // Signed out: the redeem page shows the organisation and asks the person to sign in, keeping the code.
  const anon = await newPage(browser);
  await anon.goto(`/redeem?code=${accessCode}`);
  await expect(anon.getByTestId("redeem-details")).toContainText(org.name);
  await expect(anon.getByTestId("redeem-login")).toHaveAttribute("href", new RegExp(`next=.*${accessCode.replace("-", "")}`));

  for (const [who, share] of [[sharer, true], [private_, false]] as const) {
    const p = await newPage(browser);
    await register(p, who.name, who.email);
    await p.goto(`/redeem?code=${accessCode.toLowerCase()}`);
    const box = p.getByTestId("share-consent");
    await expect(box).not.toBeChecked(); // consent is never pre-ticked
    if (share) await box.check();
    await p.getByRole("button", { name: "Claim my place" }).click();
    await p.waitForURL(/\/dashboard/);
    await expect(p.locator(".side-foot")).toContainText("Enrolled");
    // A second redemption by the same person is refused.
    await p.goto(`/redeem?code=${accessCode}`);
    await expect(p.getByText(/already enrolled/)).toBeVisible();
  }

  // The code is now used up.
  const late = await newPage(browser);
  await register(late, `Lee Late ${tag}`, uniqueEmail("grplate"));
  await late.goto(`/redeem?code=${accessCode}`);
  await expect(late.getByTestId("redeem-error")).toBeVisible();

  await ownerPage.goto(`/partner/${org.orgId}/groups`);
  await expect(ownerPage.getByTestId("prog-enrolled")).toHaveText("2");
  const rows = ownerPage.getByTestId("learner-rows");
  await expect(rows).toContainText(sharer.name);
  await expect(rows).not.toContainText(private_.name);
  // No learner account email is shown for code redemptions.
  const html = await ownerPage.content();
  expect(html).not.toContain(sharer.email);
  expect(html).not.toContain(private_.email);
});

test("an invited learner claims a seat from the emailed link", async ({ browser }) => {
  const p = await newPage(browser);
  await register(p, invitee.name, invitee.email);
  await ownerPage.goto(`/partner/${org.orgId}/groups`);
  const form = ownerPage.getByTestId("seat-invite-form");
  await form.getByLabel("Email addresses").fill(`${invitee.email}, not-an-email`);
  await form.getByRole("button", { name: "Send invitations" }).click();
  await expect(ownerPage.getByText(/1 invitation sent/)).toBeVisible();
  await expect(ownerPage.getByTestId("seats-table")).toContainText(invitee.email);

  await followEmailLink(p, invitee.email, "group-invite");
  await p.waitForURL(/\/group\/claim/);
  await expect(p.getByRole("heading", { level: 1 })).toContainText(org.name);
  await expect(p.getByTestId("share-consent")).not.toBeChecked();
  await p.getByRole("button", { name: "Claim my place" }).click();
  await p.waitForURL(/\/dashboard/);
  await ownerPage.goto(`/partner/${org.orgId}/groups`);
  await expect(ownerPage.getByTestId("prog-enrolled")).toHaveText("3");
  await expect(ownerPage.getByTestId("learner-rows")).not.toContainText(invitee.name);
});

test("members of one organisation cannot see another organisation", async ({ browser }) => {
  const p = await newPage(browser);
  await register(p, otherOwner.name, otherOwner.email);
  orgB = await createOrg(p, "&seats=3");
  for (const sub of ["", "/links", "/team", "/groups", "/commissions", "/page", "/statement.csv"]) {
    expect((await ownerPage.goto(`/partner/${orgB.orgId}${sub}`))?.status(), `org B${sub}`).toBe(404);
    expect((await p.goto(`/partner/${org.orgId}${sub}`))?.status(), `org A${sub}`).toBe(404);
  }
  for (const [path, data] of [
    ["/api/partner/links", { partner: orgB.orgId, action: "create", destination: "/pricing" }],
    ["/api/partner/team", { partner: orgB.orgId, action: "invite", email: uniqueEmail("y"), role: "admin" }],
    ["/api/partner/codes", { partner: orgB.orgId, pool: orgB.poolId, action: "create", uses: 1 }],
    ["/api/partner/seats", { partner: org.orgId, pool: orgB.poolId, action: "invite", emails: uniqueEmail("z") }],
  ] as const) {
    const r = await ownerPage.request.post(path, { data, headers: { origin: origin(ownerPage) } });
    expect(r.status(), path).toBe(404);
  }
  // Cross-origin posts are refused outright.
  const xo = await ownerPage.request.post("/api/partner/links", { data: { partner: org.orgId, action: "create", destination: "/pricing" }, headers: { origin: "https://evil.example" } });
  expect(xo.status()).toBe(403);
});
