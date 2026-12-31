import { test, expect } from "@playwright/test";
import { adminPage } from "./helpers";

/**
 * Search Console warehouse: the page shows the connection state and set-up steps, validates the property,
 * and reports stored days with totals, charts, top queries and pages, and CSV exports of the warehouse.
 */
test("shows set-up, validates the property and reports warehoused data", async ({ browser }) => {
  const page = await adminPage(browser);
  await page.goto("/admin/search");
  await expect(page.getByTestId("gsc-key")).toHaveText("Not added");
  await expect(page.getByText("Set-up steps")).toBeVisible();

  // The property must be a Domain property or a URL-prefix property.
  await page.getByLabel("Property").fill("academyoflegalassistants.com");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Enter the property as sc-domain:")).toBeVisible();
  await page.getByLabel("Property").fill("sc-domain:academyoflegalassistants.com");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Search Console settings saved.")).toBeVisible();

  // Warehoused days (sample rows locally) appear with totals, tables and exports.
  expect((await page.request.get("/api/dev/gsc-seed?days=40")).ok()).toBe(true);
  await page.goto("/admin/search");
  await expect(page.getByTestId("gsc-kpis")).toContainText("Clicks");
  await expect(page.getByTestId("gsc-queries")).toContainText("legal assistant course");
  await expect(page.getByTestId("gsc-pages")).toContainText("/insights/sample-article");
  await page.getByRole("link", { name: "All stored" }).click();
  await expect(page.getByTestId("gsc-kpis")).toContainText("Clicks");
  const csv = await page.request.get(await page.getByRole("link", { name: "Export queries CSV" }).getAttribute("href") as string);
  expect(csv.headers()["content-type"]).toContain("text/csv");
  const text = await csv.text();
  expect(text).toContain("date,query,page,clicks,impressions,ctr,position");
  expect(text).toContain("legal assistant course");
});
