// Crawls internal links on a running dev server (node scripts/check-links.mjs [admin]). Uses dev-only routes; never run against production.
import { chromium } from "playwright";
const BASE = "http://localhost:4321";
const ip = `10.9.${Math.floor(Math.random()*250)}.${Math.floor(Math.random()*250)}`;
const b = await chromium.launch();
const ctx = await b.newContext({ extraHTTPHeaders: { "cf-connecting-ip": ip } });
const p = await ctx.newPage();
const email = `crawl.${Date.now()}@example.com`;
// sign in as admin would need admin@example.com; use a learner plus admin separately
async function signIn(addr) {
  await p.goto(BASE + "/register");
  await p.fill("#name", "Crawl Tester"); await p.fill("#email", addr); await p.check('input[name="terms"]');
  await p.click('button[type="submit"]');
  const { url } = await (await p.request.get(`${BASE}/api/dev/last-link?to=${encodeURIComponent(addr)}`)).json();
  await p.goto(url); await p.click('[data-testid="confirm-signin"]'); await p.waitForLoadState();
}
const ADMIN = process.argv[2] === "admin";
if (ADMIN) {
  await p.goto(BASE + "/login"); await p.fill("#email", "admin@example.com"); await p.click('button[type="submit"]');
  const { url } = await (await p.request.get(`${BASE}/api/dev/last-link?to=admin%40example.com`)).json();
  if (!url) await signIn("admin@example.com"); else { await p.goto(url); await p.click('[data-testid="confirm-signin"]'); await p.waitForLoadState(); }
} else await signIn(email);
const o = { headers: { origin: BASE } };
console.log("unlock", (await p.request.post(`${BASE}/api/dev/unlock?assessments=all&sims=all`, o)).status());
console.log("certify", (await p.request.post(`${BASE}/api/dev/certify`, o)).status());
const seen = new Map(); const queue = ADMIN ? ["/admin"] : ["/", "/dashboard", "/learn", "/admin"]; const bad = [];
const skip = /\/api\/|\/auth\/|\/dev\/|\.pdf$|logout|\/checkout\/test|\/media\//;
while (queue.length && seen.size < 900) {
  const u = queue.shift(); if (seen.has(u)) continue;
  const r = await p.request.get(BASE + u, { maxRedirects: 0 }).catch((e) => ({ status: () => 0 }));
  const st = r.status(); seen.set(u, st);
  if (st >= 400 || st === 0) { bad.push([u, st]); continue; }
  if (st >= 300) { const loc = r.headers()["location"]; if (loc && loc.startsWith("/")) queue.push(loc.split("#")[0]); continue; }
  const ct = r.headers()["content-type"] ?? ""; if (!ct.includes("html")) continue;
  const html = await r.text();
  for (const m of html.matchAll(/href="(\/[^"#]*)"/g)) {
    let l = m[1].replace(/&amp;/g, "&"); if (ADMIN && !l.startsWith("/admin")) continue; if (skip.test(l) || l.startsWith("//")) continue;
    // limit fan-out on paginated/filter URLs
    if (/[?&](page|q|tier|area|software|availability|kind|status|range|from|to|module|pool|difficulty|format|flag|actor|action|target|role|enrolled|certified|active|focus|attempt)=/.test(l) && [...seen.keys()].filter(k=>k.split("?")[0]===l.split("?")[0]).length > 3) continue;
    if (!seen.has(l)) queue.push(l);
  }
}
console.log("crawled", seen.size, "bad", bad.length);
const ref = {}; for (const [u, s] of bad) console.log(s, u);
await b.close();
