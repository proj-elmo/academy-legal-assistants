import { test, expect } from "@playwright/test";
import { adminPage, register, uniqueEmail } from "./helpers";

/**
 * Registered-not-enrolled flow: consented registrants receive the step due for their day (never a
 * backlog), at most one promotional email a day, with prices from settings; enrolment stops it, and
 * people without marketing consent never receive it.
 */
test("the registered flow sends due steps only, once a day, and stops on enrolment", async ({ page }) => {
  await register(page, "Flow Tester", uniqueEmail("flow"), { marketing: true });
  const api = (q: string) => page.request.get(`/api/dev/flow?${q}`).then((r) => r.json());

  expect((await api("action=state")).steps).toEqual([]);
  await api("action=run");
  expect((await api("action=state")).steps, "nothing on registration day").toEqual([]);

  await api("action=age&days=1");
  await api("action=run");
  let st = await api("action=state");
  expect(st.steps).toEqual(["01-what-certification-involves"]);
  const first = st.emails[0];
  expect(first.subject).toBe("What ALA certification involves, and what you receive");
  expect(first.html).toContain("Hi Flow,");
  expect(first.html).not.toMatch(/\{\{|\[First name\]/);
  expect(first.html).toContain("nl=flw_registered_01-what-certification-involves".replace(/-/g, "_"));
  expect(first.html).toContain("Unsubscribe in one click");

  // Running again the same day sends nothing more.
  await api("action=run");
  expect((await api("action=state")).steps).toHaveLength(1);

  // Six days later only the latest due step (day 7) goes, with prices filled in from settings.
  await api("action=age&days=6");
  await api("action=run");
  st = await api("action=state");
  expect(st.steps).toEqual(["01-what-certification-involves", "07-fees-and-instalments"]);
  expect(st.emails[1].html).toMatch(/ALA Certification: £\d/);
  expect(st.emails[1].html).not.toContain("{{");

  // Enrolling stops the flow.
  await page.request.get("/api/dev/enrol");
  await api("action=age&days=3");
  await api("action=run");
  expect((await api("action=state")).steps).toHaveLength(2);
});

test("registrants without marketing consent never receive the flow", async ({ page }) => {
  await register(page, "No Consent", uniqueEmail("noflow"));
  const api = (q: string) => page.request.get(`/api/dev/flow?${q}`).then((r) => r.json());
  await api("action=age&days=1");
  await api("action=run");
  expect((await api("action=state")).steps).toEqual([]);
});

test("admin flows page lists every step with a preview, and a test send works", async ({ browser }) => {
  const admin = await adminPage(browser);
  await admin.goto("/admin/email-marketing/flows");
  await expect(admin.getByTestId("flow-state")).toHaveText("On");
  await expect(admin.getByTestId("flow-steps").locator("tbody tr")).toHaveCount(10);
  await expect(admin.getByTestId("flow-steps")).not.toContainText("{{");
  const row = admin.locator('tr[data-key="07-fees-and-instalments"]');
  await row.locator("summary").click();
  await row.getByRole("textbox").fill("flow-test@example.com");
  await row.getByRole("button", { name: "Send test" }).click();
  await expect(admin.locator(".ad-flash, [role=status]").first()).toContainText("flow-test@example.com (logged)");
});

test("prepared New Year edition is limited to subscribers who have not registered", async ({ browser }) => {
  const admin = await adminPage(browser);
  await admin.goto("/admin/email-marketing/campaigns");
  const row = admin.locator('tr[data-key="2027-01-new-year"]');
  await expect(row).toContainText("Not registered only");
});
