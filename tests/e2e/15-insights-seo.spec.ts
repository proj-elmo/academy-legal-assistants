import { test, expect, request as pwRequest } from "@playwright/test";
import { adminPage, post, register, uniqueEmail } from "./helpers";

/**
 * SEO intelligence and the agent API: dashboards render, an agent token imports a draft, cannot publish
 * (agentPublish disabled by default), the overlap check reports potential conflicts, the audit produces
 * findings, the bidirectional linking workflow proposes an amendment that an admin applies, registry
 * edits are recorded, and CSV exports work. Fixtures use the "seo-test-" slug prefix and are removed.
 */
test.describe.configure({ mode: "serial" });

test("SEO intelligence dashboards and the agent API", async ({ browser, baseURL }) => {
  const page = await adminPage(browser);
  page.on("dialog", (d) => d.accept());
  const stamp = Date.now().toString(36);

  // A token for the agent (scopes include publish, to prove the settings gate still refuses).
  const tok = await (await post(page, "/api/dev/agent-token", { name: "e2e SEO agent", scopes: ["read", "plan", "draft", "links", "review", "seo", "analytics", "publish"] })).json();
  expect(tok.ok).toBe(true);
  const agent = await pwRequest.newContext({ baseURL, extraHTTPHeaders: { authorization: `Bearer ${tok.token}` } });

  const who = await (await agent.get("/api/insights/v1/")).json();
  expect(who.ok).toBe(true);
  expect(who.data.actor.ref).toMatch(/^agent:/);
  expect((await agent.get("/api/insights/v1/seo/findings", { headers: { authorization: "Bearer ala_agt_not-a-real-token-000000000000" } })).status()).toBe(401);

  // Agent imports a draft from the article file format.
  const slug = `seo-test-agent-draft-${stamp}`;
  const query = `keeping a legal diary seo test ${stamp}`;
  const file = `---\n${JSON.stringify({ slug, title: `Test fixture: keeping a legal diary (${stamp})`, dek: "A test fixture.", format: "practical-guide", category: "practical-skills", status: "published", primaryIntent: "informational", primaryQuery: query, relatedQueries: ["legal diary"] })}\n---\n## Why a diary matters\n\nA legal diary records every key date on a matter. This test fixture is not editorial content.\n`;
  const imp = await (await agent.post("/api/insights/v1/import", { data: { kind: "article", file } })).json();
  expect(imp.ok).toBe(true);
  expect(imp.data.action).toBe("created");
  expect(imp.data.status).toBe("draft"); // "published" in the file is ignored
  expect(imp.data.warnings.join(" ")).toMatch(/drafts only/);
  const articleId = imp.data.id;

  // Re-importing an agent-authored draft updates it; drafts only.
  const again = await (await agent.post("/api/insights/v1/import", { data: { kind: "article", file } })).json();
  expect(again.data.action).toBe("updated");

  // The agent cannot publish: agent publishing is disabled in settings.
  const pub = await agent.post(`/api/insights/v1/articles/${articleId}/publish`, { data: {} });
  expect(pub.status()).toBe(403);
  expect((await pub.json()).error).toMatch(/disabled|cannot publish/i);

  // Checks run, and submitting for review moves it to "review" (never published).
  const checks = await (await agent.post(`/api/insights/v1/articles/${articleId}/checks`, { data: {} })).json();
  expect(checks.ok).toBe(true);
  expect(checks.data.blocking).toBe(true);
  const sub = await (await agent.post(`/api/insights/v1/articles/${articleId}/submit`, { data: {} })).json();
  expect(sub.data.status).toBe("review");

  // Overlap check finds the draft that already owns the query.
  const ov = await (await agent.post("/api/insights/v1/plan/overlap", { data: { title: "Keeping a legal diary", query, intent: "informational" } })).json();
  expect(ov.ok).toBe(true);
  const hit = ov.data.hits.find((h: any) => h.pageId === `article:${articleId}`);
  expect(hit).toBeTruthy();
  expect(hit.level).toBe("high");
  expect(ov.data.overall.recommendation).not.toBe("create");
  expect(ov.data.note).toMatch(/not evidence of ranking cannibalisation/);

  // Bidirectional linking: a live article gains a proposed amendment linking to a newly published one.
  const fx = await (await post(page, "/api/dev/agent-token?action=link-fixture", {})).json();
  expect(fx.ok).toBe(true);
  expect(fx.amendments.length).toBeGreaterThan(0);
  const am = fx.amendments[0];
  expect(am.replace_text).toContain("](/insights/seo-test-managing-deadlines-in-a-law-firm)");

  // Partner pages: a curated "Recommended reading" list of live articles (slot partner:<slug>).
  const org = await (await post(page, "/api/dev/partner-org?action=create", {})).json();
  expect(org.slug).toBeTruthy();
  const newTitle = (await (await agent.get(`/api/insights/v1/articles/${fx.newId}`)).json()).data.title as string;
  await post(page, `/api/dev/agent-token?action=partner-reading&slug=${org.slug}`, { ids: [fx.newId, "not-a-live-article"] });
  await page.goto(`/partners/${org.slug}`, { waitUntil: "domcontentloaded" });
  const reading = page.getByTestId("partner-reading");
  await expect(reading.getByRole("heading", { name: "Recommended reading" })).toBeVisible();
  await expect(reading.getByRole("listitem")).toHaveCount(1);
  await expect(reading.getByRole("link", { name: newTitle })).toHaveAttribute("href", /^\/insights\/seo-test-managing-deadlines-in-a-law-firm\?ref=/);

  // Affiliate link builder offers live Insights articles as destinations (and refuses unpublished ones).
  const affCtx = await browser.newContext({ baseURL });
  const aff = await affCtx.newPage();
  await register(aff, "Seo Affiliate Tester", uniqueEmail("seoaff"), { listed: false });
  expect((await post(aff, "/api/dev/affiliate", {})).ok()).toBeTruthy();
  await aff.goto("/affiliate/links", { waitUntil: "domcontentloaded" });
  await expect(aff.locator('#nl-dest optgroup[label="Insights articles"] option[value="/insights/seo-test-managing-deadlines-in-a-law-firm"]')).toHaveCount(1);
  const mk = await post(aff, "/api/affiliate/links", { destination: "/insights/seo-test-managing-deadlines-in-a-law-firm", campaign: "insights" });
  expect(mk.ok(), await mk.text()).toBeTruthy();
  expect((await mk.json()).link.url).toContain("seo-test-managing-deadlines-in-a-law-firm");
  expect((await post(aff, "/api/affiliate/links", { destination: `/insights/${slug}` })).ok()).toBeFalsy(); // a draft is not offered
  await affCtx.close();

  // Pre-publication link plan (read only).
  const plan = await (await agent.get("/api/insights/v1/links/plan?sources=1")).json();
  expect(plan.ok).toBe(true);
  expect(plan.meta.inboundTarget.min).toBe(3);

  // Audit through the agent API produces findings (stored, deterministic ids).
  const audit = await (await agent.post("/api/insights/v1/seo/audit", { data: { conflicts: false } })).json();
  expect(audit.ok).toBe(true);
  expect(audit.data.audit.current).toBeGreaterThan(0);
  const findings = await (await agent.get("/api/insights/v1/seo/findings?limit=5")).json();
  expect(findings.data.length).toBeGreaterThan(0);
  expect(findings.data[0].id).toContain(`${findings.data[0].kind}:`);

  // Agents cannot decide amendments.
  expect((await agent.post(`/api/insights/v1/links/amendments/${am.id}`, { data: { action: "apply" } })).status()).toBe(403);

  // Dashboards
  await page.goto("/admin/insights/seo");
  await expect(page.getByRole("heading", { name: "SEO intelligence", level: 1 })).toBeVisible();
  await expect(page.getByTestId("seo-kpis")).toContainText("Registry pages");
  await page.getByTestId("run-audit").click();
  await expect(page.locator(".ad-flash")).toContainText("Audit complete");

  for (const [path, heading] of [["map", "Topical authority map"], ["registry", "Search intent ownership registry"], ["opportunities", "Content opportunities"], ["conflicts", "Potential conflicts"], ["links", "Internal link graph"], ["maintenance", "Content maintenance"], ["analytics", "Editorial analytics"]]) {
    await page.goto(`/admin/insights/seo/${path}`);
    await expect(page.getByRole("heading", { name: heading, level: 1 })).toBeVisible();
  }
  await expect(page.getByTestId("attribution-limits")).toContainText("no cross-device linking");
  await page.goto("/admin/insights/seo/maintenance");
  await expect(page.getByTestId("findings-table")).toBeVisible();

  // Amendments queue: diff preview, then apply (a new revision).
  await page.goto("/admin/insights/seo/links?view=amendments");
  const row = page.getByTestId("amendments-table").locator("tr", { has: page.getByTestId(`apply-${am.id}`) });
  await expect(row.locator("ins")).toContainText("](/insights/seo-test-managing-deadlines-in-a-law-firm)");
  await page.getByTestId(`apply-${am.id}`).click();
  await expect(page.locator(".ad-flash")).toContainText("applied as a new revision");
  const links = await (await agent.get(`/api/insights/v1/articles/${fx.oldId}/links`)).json();
  expect(links.data.outbound.some((l: any) => l.dest_url === "/insights/seo-test-managing-deadlines-in-a-law-firm" && l.location === "body")).toBe(true);
  const art = await (await agent.get(`/api/insights/v1/articles/${fx.oldId}`)).json();
  expect(art.data.revisions[0].note).toContain(am.id);

  // Registry inline edit with change history.
  await page.goto(`/admin/insights/seo/registry?q=${encodeURIComponent("seo-test-keeping")}`);
  const edit = page.locator(`tr[data-page="article:${fx.oldId}"] details.seo-edit`);
  await edit.locator("summary").click();
  await edit.getByLabel("Primary topic").fill("Matter file housekeeping");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(page.locator(".ad-flash")).toContainText("history recorded");
  await page.goto(`/admin/insights/seo/registry?q=${encodeURIComponent("seo-test-keeping")}`);
  await page.locator(`tr[data-page="article:${fx.oldId}"] details.seo-edit summary`).click();
  await expect(page.locator(`tr[data-page="article:${fx.oldId}"] .seo-hist`)).toContainText("primary_topic");

  // CSV exports
  for (const path of ["registry", "conflicts", "maintenance", "links?view=recs", "analytics", "map", "opportunities", ""]) {
    const r = await page.request.get(`/admin/insights/seo${path ? "/" + path : ""}${path.includes("?") ? "&" : "?"}format=csv`);
    expect(r.status()).toBe(200);
    expect(r.headers()["content-type"]).toContain("text/csv");
  }
  const csv = await (await page.request.get("/admin/insights/seo/registry?format=csv")).text();
  expect(csv.split("\r\n")[0]).toBe("id,url,title,page_type,source,status,indexable,cluster,is_cornerstone,cornerstone,primary_topic,primary_intent,primary_query,related_queries,secondary_intents,audience,entities,purpose,products,modules,scope,exclusions,last_review_at,updated_at");
  expect(csv).toContain("Matter file housekeeping");

  // Clean up the fixtures.
  const cl = await (await post(page, "/api/dev/agent-token?action=clear", {})).json();
  expect(cl.ok).toBe(true);
  await agent.dispose();
});
