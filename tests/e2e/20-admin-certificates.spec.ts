import { test, expect } from "@playwright/test";
import { adminPage } from "./helpers";

/**
 * Admin-recorded certificates (assessed away from the platform): evidence is checked, an account and
 * profile are created, and the public pages are identical to platform certificates.
 */
const run = Date.now().toString(36);

test("record, check public pages, amend and refuse a duplicate", async ({ browser }) => {
  const page = await adminPage(browser);
  page.on("dialog", (d) => d.accept());
  const email = `recorded-${run}@example.com`;
  const name = `Rosa Hartley${run}`;

  await page.goto("/admin/certificates");
  await page.getByTestId("record-certificate").click();
  const f = page.getByTestId("record-form");
  await f.getByLabel("Email address").fill(email);
  await f.getByLabel("Full name on the certificate").fill(name);
  await f.getByLabel("Date of the final examination").fill("2026-12-01");
  await f.getByLabel("Final examination score, %").fill("74");
  await f.getByLabel("Marked by").fill("A. Invigilator");
  await f.getByLabel(/The candidate passed every module assessment/).check();
  await f.getByLabel("Headline").fill("Litigation support assistant");
  await f.getByLabel("Location").fill("Leeds");
  await f.getByLabel("Hourly rate, £ (optional)").fill("35");
  await f.getByLabel("Litigation and dispute resolution").check();
  await f.getByLabel("List the profile in the public directory").check();
  await f.getByLabel(/agreed to be listed/).check();
  const until = new Date(Date.now() + 200 * 86_400_000).toISOString().slice(0, 10);
  await f.getByLabel("Membership paid until (optional)").fill(until);

  // Below the pass mark: refused, and the form keeps what was typed.
  await f.locator("#score_percent").evaluate((el: HTMLInputElement) => el.removeAttribute("min"));
  await page.getByTestId("record-submit").click();
  await expect(page.getByTestId("record-error")).toContainText("below the pass mark");
  await expect(f.getByLabel("Email address")).toHaveValue(email);
  await expect(f.getByLabel("Headline")).toHaveValue("Litigation support assistant");

  await f.getByLabel("Final examination score, %").fill("82");
  await f.getByLabel(/The candidate passed every module assessment/).check();
  await page.getByTestId("record-submit").click();
  await expect(page.locator(".ad-flash")).toContainText("recorded and a member account created");
  await expect(page.getByTestId("cert-status")).toHaveText("valid");
  await expect(page.getByTestId("cert-tier")).toHaveText("Active ALA Certified");
  await expect(page.getByTestId("cert-evidence")).toContainText("A. Invigilator");
  const credential = (await page.locator("h1.mono").textContent())!.trim();

  // Public pages: valid, and nothing says how the assessment was taken.
  const pub = await (await browser.newContext()).newPage();
  await pub.goto(`/verify/${credential}`);
  await expect(pub.locator("main")).toContainText(name);
  for (const word of [/offline/i, /away from the platform/i, /invigilat/i, /recorded by/i, /A\. Invigilator/]) await expect(pub.locator("body")).not.toContainText(word);
  await pub.goto(`/directory?q=${encodeURIComponent(name)}`);
  await pub.getByRole("link", { name }).first().click();
  await expect(pub.locator("main")).toContainText("Litigation support assistant");
  await expect(pub.locator("main")).toContainText("£35 an hour");
  for (const word of [/offline/i, /away from the platform/i, /invigilat/i]) await expect(pub.locator("body")).not.toContainText(word);

  // Amend the name with a reason; history records it.
  const a = page.getByTestId("amend-form");
  await a.getByLabel("Full name on the certificate").fill(`${name} Jones`);
  await a.getByLabel("Reason for the change").fill("Married name");
  await a.getByRole("button", { name: "Save changes" }).click();
  await expect(page.locator(".ad-flash")).toContainText("amended");
  await expect(page.getByTestId("cert-history")).toContainText("Married name");

  // A second certificate for the same person is refused.
  await page.goto("/admin/certificates/new");
  await f.getByLabel("Email address").fill(email);
  await f.getByLabel("Full name on the certificate").fill(name);
  await f.getByLabel("Date of the final examination").fill("2026-12-01");
  await f.getByLabel("Final examination score, %").fill("90");
  await f.getByLabel("Marked by").fill("A. Invigilator");
  await f.getByLabel(/The candidate passed every module assessment/).check();
  await page.getByTestId("record-submit").click();
  await expect(page.getByTestId("record-error")).toContainText(`already has certificate ${credential}`);
});
