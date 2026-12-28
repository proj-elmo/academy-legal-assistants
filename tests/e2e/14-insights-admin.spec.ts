import { test, expect } from "@playwright/test";
import { deflateSync } from "node:zlib";
import { adminPage, distinctIp } from "./helpers";

/**
 * Editorial CMS: article workflow, checks and exceptions, preview, publish, slug change with an
 * approved redirect, taxonomy merge, image library, agent tokens, ALA Briefing digest and research
 * survey collection. Creates its own uniquely named data and archives the test article at the end.
 */
test.describe.configure({ mode: "serial" });

const run = Date.now().toString(36);

/** A tiny valid PNG generated in the test (no fixture file). */
function tinyPng(w = 4, h = 3): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b: Buffer) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type: string, data: Buffer) => { const t = Buffer.from(type); const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const c = Buffer.alloc(4); c.writeUInt32BE(crc(Buffer.concat([t, data]))); return Buffer.concat([len, t, data, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.concat(Array.from({ length: h }, () => Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 3, 0x14)])));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

/** A substantive body: two sections, real prose length, two contextual internal links (no unpublished /insights links). */
function body(): string {
  const para = "A careful legal assistant keeps the matter file complete, records each instruction in a dated file note, checks deadlines against the diary and raises anything unclear with the supervising solicitor before acting on it. ";
  const section = Array.from({ length: 9 }, () => para.repeat(2)).join("\n\n");
  return [
    "## Why file discipline matters", "",
    "See the [qualification](/qualification) and try the [free lesson](/first-day) to practise these habits.", "",
    section, "", "## Building the habit", "", section,
  ].join("\n");
}

test("editor builds, checks, publishes and archives an article", async ({ browser }) => {
  const page = await adminPage(browser);
  page.on("dialog", (d) => d.accept());
  const flash = page.locator(".ad-flash");
  const title = `File notes that protect the matter ${run}`;

  // Create through the list page.
  await page.goto("/admin/insights/articles");
  const nf = page.getByTestId("new-article-form");
  await nf.getByLabel("Working title").fill(title);
  await nf.getByLabel("Format").selectOption("practical-guide");
  await nf.getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  await expect(page.getByTestId("article-status")).toHaveText("Idea");
  const editorUrl = page.url();

  // Fill the editor and see the server-rendered live preview.
  const form = page.getByTestId("article-form");
  await form.getByLabel("Category").selectOption("practical-skills");
  await form.getByLabel("Standfirst").fill("How dated, specific file notes keep a matter safe and make supervision straightforward.");
  await form.getByLabel(/^SEO title/).fill(`File notes for legal assistants ${run}`);
  await form.getByLabel(/^Meta description/).fill("A practical guide to writing clear, dated file notes that protect the client, the firm and the supervising solicitor.");
  await page.locator("#f-body").fill(body());
  await expect(page.getByTestId("md-preview")).toContainText("Why file discipline matters");
  await expect(page.getByTestId("md-preview")).toContainText("internal");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(flash).toContainText("Saved (revision");

  // Move through the workflow to Approved.
  for (const next of ["Planned", "Draft", "Fact-check required", "Editorial review", "Approved"]) {
    await page.getByTestId("next-status").click();
    await expect(page.getByTestId("article-status")).toHaveText(next);
  }

  // Blocking checks stop publication.
  await expect(page.getByTestId("checks-summary")).toContainText("blocking");
  await page.getByTestId("publish-now").click();
  await expect(flash).toContainText("Publication blocked");

  // Record exceptions (reason required) for the checks that are genuinely not applicable in this test environment.
  for (const id of ["sources", "brief", "intent", "cluster", "cornerstone", "inbound", "ownership"]) {
    const li = page.locator(`[data-testid="checks"] [data-check="${id}"]`);
    if (!(await li.count())) continue;
    const details = li.locator("details");
    if (!(await details.count())) continue;
    await details.locator("summary").click();
    await li.getByRole("textbox").fill(`E2E run ${run}: requirement covered outside this test environment.`);
    await li.getByRole("button", { name: "Record exception" }).click();
    await expect(flash).toContainText("Exception recorded");
  }
  await expect(page.locator('[data-testid="checks"] .ins-check.excepted').first()).toContainText("Exception:");
  // A non-exceptable check offers no exception form.
  await expect(page.locator('[data-testid="checks"] [data-check="metadata"] details')).toHaveCount(0);

  // Preview through the token link.
  await page.getByTestId("make-preview").click();
  await expect(flash).toContainText("Preview link ready");
  const previewHref = await page.getByTestId("preview-url").inputValue();
  const u = new URL(previewHref);
  const pv = await page.request.get(u.pathname + u.search);
  expect(pv.status()).toBe(200);
  expect(await pv.text()).toContain(title);

  // Publish now (remaining checks pass).
  await expect(page.getByTestId("checks-summary")).toHaveText("Ready");
  await page.getByTestId("publish-now").click();
  await expect(flash).toContainText("Published");
  await expect(page.getByTestId("article-status")).toHaveText("Published");

  // Change the slug of a published article: needs an explicit redirect approval.
  const slugForm = page.getByTestId("slug-form");
  const oldSlug = await slugForm.getByLabel("New slug").inputValue();
  const newSlug = `file-notes-guide-${run}`;
  await slugForm.getByLabel("New slug").fill(newSlug);
  await slugForm.getByLabel("Reason").fill("Shorter, clearer URL");
  await slugForm.getByLabel(/I approve a permanent redirect/).check();
  await slugForm.getByRole("button", { name: "Change slug" }).click();
  await expect(flash).toContainText(`now redirects permanently to /insights/${newSlug}`);
  await page.goto("/admin/insights/redirects");
  await expect(page.getByTestId("redirects-table")).toContainText(`/insights/${oldSlug}`);

  // Revision history with a diff.
  await page.goto(editorUrl + "#revisions");
  await page.locator("#revisions").getByRole("link", { name: "Changes" }).nth(1).click();
  await expect(page.getByTestId("diff-view")).toBeVisible();

  // Archive the published article: explicit confirmation and URL behaviour required (404 here).
  await page.goto(editorUrl);
  await page.locator(".ins-danger summary").click();
  const af = page.getByTestId("archive-form");
  await af.getByLabel("Reason").fill("End of e2e run");
  await af.getByLabel(/404 Not found/).check();
  await af.getByLabel(/should go offline/).check();
  await af.getByRole("button", { name: "Archive" }).click();
  await expect(flash).toContainText("Archived");
  await expect(page.getByTestId("article-status")).toHaveText("Archived");
});

test("taxonomy, images and agent tokens", async ({ browser }) => {
  const page = await adminPage(browser);
  page.on("dialog", (d) => d.accept());
  const flash = page.locator(".ad-flash");

  // Create two tags and merge one into the other.
  await page.goto("/admin/insights/taxonomy");
  for (const name of [`Diary keeping ${run}`, `Diary management ${run}`]) {
    const tf = page.getByTestId("tag-create-form");
    await tf.getByLabel("Tag name").fill(name);
    await tf.getByRole("button", { name: "Create tag" }).click();
    await expect(flash).toContainText("created");
  }
  const fromId = `diary-keeping-${run}`;
  await page.goto(`/admin/insights/taxonomy?tag=${fromId}#tags`);
  const mf = page.getByTestId("merge-form");
  await mf.getByLabel("Target tag").selectOption(`diary-management-${run}`);
  await mf.getByLabel(/Merge \(cannot be undone/).check();
  await mf.getByRole("button", { name: "Merge tags" }).click();
  await expect(flash).toContainText("Tag merged");
  await expect(page.locator(`[data-tag="${fromId}"]`)).toContainText("merged");

  // Upload an image with licence metadata.
  await page.goto("/admin/insights/images");
  const imf = page.getByTestId("image-form");
  await imf.getByLabel("Image file").setInputFiles({ name: "square.png", mimeType: "image/png", buffer: tinyPng(4, 3) });
  await imf.getByLabel("Title").fill(`Test square ${run}`);
  await imf.getByLabel("Alt text").fill("A small dark green rectangle");
  await imf.getByLabel("Source").selectOption("original");
  await imf.getByLabel("Licence or usage rights").fill("Created by the Academy; all rights reserved");
  await imf.getByLabel("Attribution requirements").fill("None required");
  await imf.getByRole("button", { name: "Upload" }).click();
  await expect(flash).toContainText("(4×3)");
  await expect(page.getByTestId("image-grid")).toContainText(`Test square ${run}`);

  // Create an agent token (shown once) and revoke it.
  await page.goto("/admin/insights/agents");
  const tkf = page.getByTestId("token-form");
  await tkf.getByLabel("Name").fill(`E2E agent ${run}`);
  await tkf.getByRole("checkbox", { name: /draft/ }).check();
  await tkf.getByRole("button", { name: "Create token" }).click();
  await expect(page.getByTestId("fresh-token")).toContainText("ala_agt_");
  const row = page.locator("tr", { hasText: `E2E agent ${run}` });
  await expect(row.getByTestId("token-status")).toHaveText("active");
  await page.reload();
  await expect(page.getByTestId("fresh-token")).toHaveCount(0);
  await row.getByRole("button", { name: "Revoke" }).click();
  await expect(flash).toContainText("revoked");
  await expect(page.locator("tr", { hasText: `E2E agent ${run}` }).getByTestId("token-status")).toHaveText("revoked");
});

test("newsletter digest and research survey", async ({ browser }) => {
  const page = await adminPage(browser);
  page.on("dialog", (d) => d.accept());
  const flash = page.locator(".ad-flash");

  // Generate a digest draft and look at it.
  // The old address moves to the Email marketing section.
  await page.goto("/admin/insights/newsletter");
  await expect(page).toHaveURL(/\/admin\/email-marketing$/);
  await expect(page.getByTestId("em-kpis")).toBeVisible();
  await expect(page.getByTestId("em-checks")).toBeVisible();
  await page.goto("/admin/email-marketing/campaigns");
  await page.getByTestId("generate-digest").click();
  await expect(flash).toContainText("Digest drafted");
  await expect(page.getByTestId("campaign-status")).toHaveText("draft");
  await expect(page.getByTestId("email-preview")).toBeVisible();
  const cf = page.getByTestId("campaign-form");
  await cf.getByLabel("Subject").fill(`ALA Briefing test ${run}`);
  await cf.getByRole("button", { name: "Save draft" }).click();
  await expect(flash).toContainText("Campaign saved");
  await page.getByTestId("test-send").click();
  await expect(flash).toContainText("Test sent to");
  // A test to other addresses, unmarked, reaches each of them; a bad address is refused.
  const tf = page.getByTestId("test-form");
  await tf.getByLabel("Send test to").fill("not-an-address");
  await page.getByTestId("test-send").click();
  await expect(flash).toContainText("Not a valid email address: not-an-address");
  await tf.getByLabel("Send test to").fill(`gm-${run}@example.com, ol-${run}@example.com`);
  await tf.getByLabel(/First name for/).fill("Priya");
  await page.getByTestId("test-send").click();
  await expect(flash).toContainText(`Test sent to gm-${run}@example.com`);
  await expect(flash).toContainText(`ol-${run}@example.com`);

  // A prepared draft (content/email/*.md) becomes a draft campaign once; afterwards it links to it.
  await page.goto("/admin/email-marketing/campaigns");
  const prep = page.getByTestId("prepared-drafts").locator('tr[data-key="2027-01-first-edition"]');
  const createBtn = prep.getByRole("button", { name: "Create draft" });
  if (await createBtn.count()) {
    await createBtn.click();
    await expect(flash).toContainText("Draft campaign created from the prepared draft");
  } else {
    await prep.getByRole("link", { name: /Open draft/ }).click();
  }
  await expect(page.getByTestId("campaign-form").getByLabel("Subject")).toHaveValue("New opportunities to work with UK law firms in 2027");
  await expect(page.getByTestId("campaign-form").getByLabel("Email body")).toHaveValue(/^Hi \[First name\],/);
  await page.goto("/admin/email-marketing/campaigns");
  await expect(prep.getByRole("link", { name: /Open draft/ })).toBeVisible();

  // Import a consented list: new addresses become active; a repeat import changes nothing.
  await page.goto("/admin/email-marketing/subscribers#import");
  const im = page.getByTestId("import-subscribers");
  const csv = `"Email Address","First Name","Last Name","Tags"\nimp-a-${run}@example.com,Ana,Import,"vip, 2026"\nimp-b-${run}@example.com,,,\nnot-an-address,No,One,`;
  await im.getByLabel("CSV file").setInputFiles({ name: "list.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await im.getByLabel("List name").fill("E2E list");
  await im.getByLabel("Where they agreed").fill("Academy website sign-up form");
  await im.getByLabel(/Everyone on this list agreed/).check();
  await im.getByRole("button", { name: "Import" }).click();
  await expect(flash).toContainText("Imported 2 subscribers. Skipped: 1 not valid addresses.");
  await expect(page.getByTestId("subscribers-table")).toContainText(`imp-a-${run}@example.com`);
  await page.getByTestId("import-panel").locator("summary").click();
  await im.getByLabel("Or paste email addresses").fill(`imp-a-${run}@example.com`);
  await im.getByLabel("List name").fill("E2E list");
  await im.getByLabel("Where they agreed").fill("Academy website sign-up form");
  await im.getByLabel(/Everyone on this list agreed/).check();
  await im.getByRole("button", { name: "Import" }).click();
  await expect(flash).toContainText("Imported 0 subscribers. Skipped: 1 already subscribed.");

  // Sending settings save, and a batch larger than the daily limit is refused.
  await page.goto("/admin/email-marketing/settings");
  const st = page.getByTestId("em-settings");
  await st.getByLabel("Emails per day").fill("95");
  await st.getByLabel("Emails per hourly batch").fill("200");
  await st.getByRole("button", { name: "Save" }).click();
  await expect(flash).toContainText("cannot be larger than the daily limit");
  await st.getByLabel("Emails per hourly batch").fill("40");
  await st.getByRole("button", { name: "Save" }).click();
  await expect(flash).toContainText("Sending settings saved");
  await expect(page.getByTestId("em-setup")).toContainText("RESEND_API_KEY");

  // Research: create, define a survey, open it, answer publicly.
  await page.goto("/admin/insights/research");
  const nr = page.getByTestId("new-research");
  await nr.getByLabel("Title").fill(`Remote support survey ${run}`);
  await nr.getByRole("button", { name: "Create" }).click();
  await expect(page.getByTestId("research-status")).toHaveText("planning");
  const survey = { questions: [
    { id: "role", type: "single", prompt: "Which best describes your role?", options: [{ id: "assistant", label: "Legal assistant" }, { id: "paralegal", label: "Paralegal" }] },
    { id: "remote", type: "scale", prompt: "How much of your week is remote?", min: 1, max: 5, minLabel: "None", maxLabel: "All" },
  ] };
  const rf = page.getByTestId("research-form");
  await rf.getByLabel("Minimum responses to publish").fill("10");
  await rf.getByLabel("Survey questions (JSON)").fill(JSON.stringify(survey));
  await rf.getByRole("button", { name: "Save project" }).click();
  await expect(flash).toContainText("Project saved");
  await expect(page.getByTestId("research-to-published")).toHaveCount(0);
  await page.getByTestId("research-to-collecting").click();
  await expect(page.getByTestId("research-status")).toHaveText("collecting");
  const surveyPath = new URL(page.url()).pathname.replace("/admin/insights/research/", "/insights/research/");

  const pub = await (await browser.newContext()).newPage();
  await distinctIp(pub);
  await pub.goto(surveyPath + "?p=e2e-partner");
  const sf = pub.getByTestId("survey-form");
  await sf.getByLabel("Paralegal").check();
  await sf.getByLabel("4", { exact: true }).check();
  await sf.getByLabel(/taking part voluntarily/).check();
  await sf.getByRole("button", { name: "Submit my answers" }).click();
  await expect(pub.getByTestId("survey-thanks")).toBeVisible();

  // Aggregates only, suppressed below ten responses; the publication gate shows progress.
  await page.reload();
  await expect(page.getByTestId("publish-gate")).toContainText("1 of 10");
  await expect(page.getByTestId("research-results").getByTestId("suppressed").first()).toBeVisible();
});

test("apply agreed publication dates reports applied and skipped articles", async ({ browser }) => {
  const page = await adminPage(browser);
  page.on("dialog", (d) => d.accept());
  await page.goto("/admin/insights/articles");
  await page.getByTestId("apply-agreed-dates").getByRole("button", { name: "Apply agreed publication dates" }).click();
  await expect(page.locator(".ad-flash")).toContainText(/article date\(s\) applied/);
});
