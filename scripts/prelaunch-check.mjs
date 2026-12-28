#!/usr/bin/env node
/**
 * Launch-day checks against a deployed site. Read-only apart from one manual cron run when
 * CRON_SECRET is given (the daily jobs are idempotent).
 *
 *   node scripts/prelaunch-check.mjs https://academyoflegalassistants.com
 *   CRON_SECRET=... node scripts/prelaunch-check.mjs https://academyoflegalassistants.com
 *   EXPECT_ORIGIN=https://academyoflegalassistants.com node scripts/prelaunch-check.mjs http://localhost:8799
 *
 * Exits 1 if any check fails. See docs/LAUNCH_RUNBOOK.md.
 */
const base = (process.argv[2] || "").replace(/\/$/, "");
if (!/^https?:\/\//.test(base)) { console.error("Usage: node scripts/prelaunch-check.mjs <base-url>"); process.exit(2); }
const cron = process.env.CRON_SECRET || "";
const results = [];
const check = (name, ok, detail = "") => results.push({ name, ok: !!ok, detail });
const get = (path, init = {}) => fetch(base + path, { redirect: "manual", ...init });

const home = await get("/");
const h = (n) => home.headers.get(n) ?? "";
const html = await home.text();
check("Home page loads (200, no preview password)", home.status === 200, `status ${home.status}`);
check("HSTS header (production only)", /max-age=\d+/.test(h("strict-transport-security")), h("strict-transport-security") || "missing");
check("Content-Security-Policy header", h("content-security-policy").length > 20, h("content-security-policy") ? "" : "missing");
check("X-Frame-Options DENY", h("x-frame-options") === "DENY", h("x-frame-options") || "missing");
check("X-Content-Type-Options nosniff", h("x-content-type-options") === "nosniff");
check("Referrer-Policy", !!h("referrer-policy"));
check("Home page is indexable", !/<meta[^>]+name="robots"[^>]+noindex/i.test(html) && !/noindex/i.test(h("x-robots-tag")));
check("No site-builder credit in the footer", !html.includes("Elmfields Legal Marketing"));

const robots = await get("/robots.txt");
const robotsTxt = await robots.text();
check("robots.txt loads", robots.status === 200, `status ${robots.status}`);
check("robots.txt lists the sitemap", /^Sitemap:\s*\S+/im.test(robotsTxt));
check("robots.txt does not block the whole site", !/^Disallow:\s*\/\s*$/im.test(robotsTxt));

const smi = await get("/sitemap-index.xml");
const smiXml = await smi.text();
check("sitemap-index.xml loads", smi.status === 200 && smiXml.includes("<sitemapindex"), `status ${smi.status}`);
// EXPECT_ORIGIN: the public address the build was made for, when checking a copy at another address.
const origin = process.env.EXPECT_ORIGIN || new URL(base).origin;
const locs = [...smiXml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
check("Sitemaps use this site's address", locs.length > 0 && locs.every((l) => l.startsWith(origin)), locs.find((l) => !l.startsWith(origin)) ?? "");
const urls = [];
for (const l of locs) {
  try { const r = await fetch(l.replace(origin, base)); urls.push(...[...(await r.text()).matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1])); } catch { /* reported below */ }
}
const privateUrl = urls.find((u) => /\/(admin|api|dev|checkout|dashboard|learn|account|cpd|auth)(\/|$)|\/insights\/briefing/.test(new URL(u).pathname));
check("Sitemaps list public pages only", urls.length > 10 && !privateUrl, privateUrl ?? `${urls.length} URLs`);
const testUrl = urls.find((u) => /e2e|test-article|lorem/i.test(u));
check("No test articles in the sitemaps", !testUrl, testUrl ?? "");

for (const p of ["/api/dev/last-link?to=x%40example.com", "/dev/outbox", "/checkout/test"]) {
  const r = await get(p);
  check(`Development route switched off: ${p.split("?")[0]}`, r.status === 404, `status ${r.status}`);
}
const admin = await get("/admin");
check("Admin needs sign-in", [302, 303, 401, 403, 404].includes(admin.status) && !(admin.status === 200), `status ${admin.status} ${admin.headers.get("location") ?? ""}`);
const hook = await get("/api/stripe/webhook", { method: "POST", body: "{}", headers: { "content-type": "application/json" } });
const hookBody = await hook.text();
check("Stripe webhook configured and rejects unsigned calls", hook.status === 400, `status ${hook.status} ${hookBody.slice(0, 60)}`);
const cronAnon = await get("/api/cron", { method: "POST" });
check("Cron endpoint hidden without the secret", cronAnon.status === 404, `status ${cronAnon.status}`);
if (cron) {
  const r = await get("/api/cron", { method: "POST", headers: { authorization: `Bearer ${cron}` } });
  const j = await r.json().catch(() => ({}));
  check("Cron jobs run with the secret", r.status === 200 && j.ok === true, `status ${r.status}`);
} else results.push({ name: "Cron jobs run with the secret", ok: null, detail: "skipped: set CRON_SECRET to include" });

const pricing = await (await get("/pricing")).text();
check("Pricing page shows prices in pounds", /£\d/.test(pricing));
const login = await get("/login");
check("Sign-in page loads", login.status === 200);

let failed = 0;
for (const r of results) {
  const mark = r.ok === null ? "SKIP" : r.ok ? "PASS" : "FAIL";
  if (r.ok === false) failed++;
  console.log(`${mark}  ${r.name}${r.detail && r.ok !== true ? `  (${r.detail})` : ""}`);
}
console.log(`\n${results.filter((r) => r.ok).length} passed, ${failed} failed, ${results.filter((r) => r.ok === null).length} skipped`);
process.exit(failed ? 1 : 0);
