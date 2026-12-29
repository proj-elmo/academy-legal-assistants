import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { adminPage } from "./helpers";

/**
 * Social media asset generator: the admin picks platform, content type and format; the page draws the
 * post on canvas from library copy with prices from settings, and exports PNG, ZIP, PDF or video.
 */
test("generates carousels, statics and videos with working downloads", async ({ browser }) => {
  test.setTimeout(180_000);
  const page = await adminPage(browser);
  await page.goto("/admin/social");
  await expect(page.getByRole("heading", { name: "Social media assets" })).toBeVisible();

  // Carousel: several slides, a caption with the tracked link and prices from settings, ZIP and PDF downloads.
  await page.goto("/admin/social?platform=linkedin&type=fees&format=carousel&topic=fees-options&v=0");
  await expect(page.getByTestId("social-canvas")).toHaveCount(5);
  const caption = await page.getByTestId("social-caption").inputValue();
  expect(caption).toMatch(/£\d/);
  expect(caption).not.toMatch(/\{\{/);
  expect(caption).toContain("utm_source=linkedin");
  expect(caption).toContain("utm_campaign=fees-options");
  expect(await page.getByTestId("social-alt").locator("li").count()).toBe(5);

  const [pdf] = await Promise.all([page.waitForEvent("download"), page.getByTestId("social-pdf").click()]);
  expect(pdf.suggestedFilename()).toBe("ala-linkedin-carousel-fees-options.pdf");
  const pdfBytes = readFileSync((await pdf.path())!);
  expect(pdfBytes.subarray(0, 5).toString()).toBe("%PDF-");
  expect(pdfBytes.toString("latin1").match(/\/Type \/Page /g)?.length).toBe(5);

  const [zip] = await Promise.all([page.waitForEvent("download"), page.getByTestId("social-zip").click()]);
  const zipBytes = readFileSync((await zip.path())!);
  expect(zipBytes.readUInt32LE(0)).toBe(0x04034b50);
  expect(zipBytes.toString("latin1")).toContain("ala-linkedin-carousel-fees-options-05.png");

  // Editing text redraws the slide.
  const before = await page.getByTestId("social-canvas").first().evaluate((c: HTMLCanvasElement) => c.toDataURL());
  await page.getByTestId("edit-0-title").fill("A different heading");
  const after = await page.getByTestId("social-canvas").first().evaluate((c: HTMLCanvasElement) => c.toDataURL());
  expect(after).not.toBe(before);

  // Static: one image, a PNG download, and "Generate another" moves to the next design.
  await page.goto("/admin/social?platform=instagram&type=benefits&format=static&v=0");
  await expect(page.getByTestId("social-canvas")).toHaveCount(1);
  expect(await page.getByTestId("social-caption").inputValue()).toContain("link in bio");
  const [png] = await Promise.all([page.waitForEvent("download"), page.getByTestId("social-png").click()]);
  const pngBytes = readFileSync((await png.path())!);
  expect(pngBytes.subarray(1, 4).toString()).toBe("PNG");
  // Downloads carry no metadata: only the chunks needed to show the image.
  const chunks: string[] = [];
  for (let i = 8; i < pngBytes.length; i += 12 + pngBytes.readUInt32BE(i)) chunks.push(pngBytes.subarray(i + 4, i + 8).toString("latin1"));
  expect(new Set(chunks)).toEqual(new Set(["IHDR", "IDAT", "IEND"]));
  await page.getByTestId("social-another").click();
  await expect(page.getByTestId("social-variant")).toContainText("Design 2 of");

  // X keeps within 280 characters (a link counts as 23).
  await page.goto("/admin/social?platform=x&type=comprehensive&format=static&v=0");
  const x = await page.getByTestId("social-caption").inputValue();
  expect(x.replace(/https?:\/\/\S+/, "x".repeat(23)).length).toBeLessThanOrEqual(280);

  // Awareness posts come from real lesson summaries.
  await page.goto("/admin/social?platform=linkedin&type=awareness&format=carousel&topic=lesson-m13-l05&v=0");
  expect(await page.getByTestId("social-caption").inputValue()).toContain("Undertakings are professionally binding");

  // Platform walkthrough: a recorded journey replayed with cursor and camera, recorded to video.
  await page.goto("/admin/social?platform=linkedin&format=walkthrough&topic=simulation&v=0");
  await expect(page.getByTestId("social-canvas")).toHaveCount(1);
  expect(await page.getByTestId("social-caption").inputValue()).toContain("utm_campaign=walkthrough-simulation");
  // Every on-screen caption can be edited before recording; the preview shows the step being edited.
  const canvas = page.getByTestId("social-canvas");
  const w0 = await canvas.evaluate((c: HTMLCanvasElement) => c.toDataURL());
  await page.getByText("Step 3 of", { exact: false }).click();
  const w1 = await canvas.evaluate((c: HTMLCanvasElement) => c.toDataURL());
  expect(w1).not.toBe(w0);
  await page.getByTestId("edit-step-2").fill("Spot the change of bank details");
  expect(await canvas.evaluate((c: HTMLCanvasElement) => c.toDataURL())).not.toBe(w1);
  await page.getByText("Walkthrough title").click();
  await page.getByTestId("edit-walk-title").fill("Inside an assignment");
  const [walk] = await Promise.all([page.waitForEvent("download", { timeout: 90_000 }), page.getByTestId("social-record").click()]);
  expect(walk.suggestedFilename()).toMatch(/^ala-linkedin-walkthrough-simulation\.(mp4|webm)$/);
  expect(readFileSync((await walk.path())!).length).toBeGreaterThan(50_000);

  // Short clips: only the key steps, sped up, so the recording is far shorter than the full walkthrough.
  await page.goto("/admin/social?platform=tiktok&format=walkthrough&topic=platform-tour&v=0");
  await expect(page.getByTestId("social-length")).toHaveValue("short");
  const shortSecs = Number((await page.getByTestId("social-record").textContent())!.match(/\((\d+)s\)/)![1]);
  await page.goto("/admin/social?platform=tiktok&format=walkthrough&topic=platform-tour&len=full&v=0");
  const fullSecs = Number((await page.getByTestId("social-record").textContent())!.match(/\((\d+)s\)/)![1]);
  expect(shortSecs).toBeLessThanOrEqual(22);
  expect(fullSecs).toBeGreaterThan(shortSecs * 2);

  // Animated slides video: records a file in the browser.
  await page.goto("/admin/social?platform=instagram&type=free&format=video&v=0");
  await expect(page.getByTestId("social-canvas")).toHaveCount(1);
  const [video] = await Promise.all([page.waitForEvent("download", { timeout: 90_000 }), page.getByTestId("social-record").click()]);
  expect(video.suggestedFilename()).toMatch(/^ala-instagram-video-free-lesson-short\.(mp4|webm)$/);
  expect(readFileSync((await video.path())!).length).toBeGreaterThan(20_000);
});
