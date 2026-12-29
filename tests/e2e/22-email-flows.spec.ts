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

test("admin can edit, move, switch off, add, test and reset flow steps", async ({ browser }) => {
  const admin = await adminPage(browser);
  admin.on("dialog", (d) => d.accept());
  await admin.goto("/admin/email-marketing/flows");
  await expect(admin.getByTestId("flow-state")).toHaveText("On");
  await expect(admin.getByTestId("flow-steps").locator("tbody tr")).toHaveCount(10);
  await expect(admin.getByTestId("flow-steps")).not.toContainText("{{");

  // Edit day 7: a clash with day 1 is refused and keeps what was typed; an unknown placeholder too.
  await admin.locator('tr[data-key="07-fees-and-instalments"]').getByRole("link", { name: /Edit/ }).click();
  await expect(admin.getByTestId("step-source")).toHaveText("Original");
  await admin.getByLabel("Day").fill("1");
  await admin.getByLabel("Subject").fill("Fees for {{certification}} and more");
  await admin.getByTestId("step-save").click();
  await expect(admin.getByTestId("step-error")).toContainText("Day 1 already has a step");
  await expect(admin.getByLabel("Subject")).toHaveValue("Fees for {{certification}} and more");
  await admin.getByLabel("Day").fill("8");
  await admin.getByLabel("Email body").fill("Hi [First name],\n\nThe fee is {{price}}.\n\n[Compare the options](/pricing)");
  await admin.getByTestId("step-save").click();
  await expect(admin.getByTestId("step-error")).toContainText("Unknown placeholder: {{price}}");
  await admin.getByLabel("Email body").fill("Hi [First name],\n\nALA Certification is {{certification}}.\n\n[Compare the options](/pricing)");
  await admin.getByTestId("step-save").click();
  await expect(admin.getByTestId("step-source")).toHaveText("Edited");
  await expect(admin.frameLocator('[data-testid="step-preview"]').locator("body")).toContainText(/ALA Certification is £\d/);

  // A test send uses the saved version.
  await admin.getByTestId("step-test").getByLabel("Send test to").fill("flow-test@example.com");
  await admin.getByTestId("step-test").getByRole("button", { name: "Send test" }).click();
  await expect(admin.locator(".ad-flash, [role=status]").first()).toContainText(/Test of "Fees for £\d+(\.\d+)? and more" sent to flow-test@example.com \(logged\)/);

  // The list shows the new day and the edit; switch it off.
  await admin.goto("/admin/email-marketing/flows");
  const row = admin.locator('tr[data-key="07-fees-and-instalments"]');
  await expect(row.locator("td").first()).toHaveText("8");
  await expect(row).toContainText("Edited");
  await row.getByRole("link", { name: /Edit/ }).click();
  await admin.getByLabel("Send this step").uncheck();
  await admin.getByTestId("step-save").click();
  await expect(admin.getByTestId("step-state")).toHaveText("Off");

  // Reset restores the original wording and day.
  await admin.getByTestId("step-reset").click();
  await expect(admin.getByTestId("step-source")).toHaveText("Original");
  await expect(admin.getByLabel("Day")).toHaveValue("7");

  // Add a step on day 30, then delete it.
  await admin.goto("/admin/email-marketing/flows");
  await admin.getByTestId("step-add").click();
  await admin.getByLabel("Day").fill("30");
  await admin.getByLabel("Subject").fill("One more thing");
  await admin.getByTestId("step-save").click();
  await expect(admin.getByTestId("step-source")).toHaveText("Added in admin");
  await admin.goto("/admin/email-marketing/flows");
  await expect(admin.getByTestId("flow-steps").locator("tbody tr")).toHaveCount(11);
  await admin.locator("tr", { hasText: "One more thing" }).getByRole("link", { name: /Edit/ }).click();
  await admin.getByTestId("step-reset").click();
  await expect(admin.getByTestId("flow-steps").locator("tbody tr")).toHaveCount(10);
});

test("prepared New Year edition is limited to subscribers who have not registered", async ({ browser }) => {
  const admin = await adminPage(browser);
  await admin.goto("/admin/email-marketing/campaigns");
  const row = admin.locator('tr[data-key="2027-01-new-year"]');
  await expect(row).toContainText("Not registered only");
});
