// Records the platform walkthroughs in content/social/walkthroughs.json against a running dev server:
// one screenshot per step plus the click target and camera area, for the social media walkthrough videos.
//   node scripts/capture-walkthroughs.mjs [walkthrough-id ...]      (BASE=http://localhost:4321 by default)
// Learner walkthroughs use a fresh demo account named "Sam" (an @example.com address) with seeded progress.
import { chromium } from "playwright";
import { mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";

const BASE = process.env.BASE ?? "http://localhost:4321";
const VW = 1440, VH = 900;
const { walkthroughs } = JSON.parse(readFileSync("content/social/walkthroughs.json", "utf8"));
const OUT_JSON = "content/social/walkthrough-captures.json";
const captures = existsSync(OUT_JSON) ? JSON.parse(readFileSync(OUT_JSON, "utf8")) : {};
const only = process.argv.slice(2);

const b = await chromium.launch();

async function learnerContext(n) {
  const ctx = await b.newContext({ baseURL: BASE, viewport: { width: VW, height: VH }, deviceScaleFactor: 1.5, reducedMotion: "reduce", extraHTTPHeaders: { "cf-connecting-ip": `10.77.0.${n}` } });
  const p = await ctx.newPage();
  const email = `walkthrough.${Date.now()}.${n}@example.com`;
  await p.goto("/register");
  await p.getByLabel("Full name").fill("Sam");
  await p.getByLabel("Email address").fill(email);
  await p.getByLabel(/Years of experience/).fill("5");
  await p.getByLabel(/List my basic profile/).uncheck();
  await p.getByLabel(/I accept the/).check();
  await p.getByRole("button", { name: /Email me a sign-in link/ }).click();
  await p.getByTestId("check-email").waitFor();
  const { url } = await (await p.request.get(`/api/dev/last-link?to=${encodeURIComponent(email)}`)).json();
  await p.goto(new URL(url).pathname + new URL(url).search);
  await p.getByTestId("confirm-signin").click();
  await p.waitForURL(/dashboard|learn/);
  // Modules 1 to 13 complete (so the completion day simulation is open), module 14 under way.
  await p.request.get("/api/dev/seed-progress?enrol=1&modules=14");
  return p;
}

async function box(p, sel) {
  if (!sel) return null;
  const loc = p.locator(sel).first();
  if (!(await loc.count())) return null;
  const bb = await loc.boundingBox();
  if (!bb) return null;
  const r = (v) => Math.round(v);
  return { x: r(bb.x), y: r(bb.y), w: r(bb.width), h: r(bb.height) };
}

async function act(p, a) {
  if (a.goto) {
    await p.goto(a.goto);
    const essential = p.locator('[data-consent-choice="essential"]');
    if (await essential.isVisible().catch(() => false)) await essential.click();
  }
  if (a.click) await p.locator(a.click).first().click();
  if (a.fill) await p.locator(a.fill[0]).first().fill(a.fill[1]);
  if (a.scrollTo) await p.locator(a.scrollTo).first().evaluate((el) => el.scrollIntoView({ block: "center" }));
  if (a.scrollBy) await p.mouse.wheel(0, a.scrollBy);
  if (a.waitUrl) await p.waitForURL(new RegExp(a.waitUrl));
  if (a.closeBrief) {
    const brief = p.locator("[data-brief]");
    if ((await brief.count()) && (await brief.evaluate((d) => d.open))) await brief.getByRole("button", { name: "Back to work" }).click();
  }
  if (a.wait) await p.waitForTimeout(a.wait);
}

let n = 1;
for (const w of walkthroughs) {
  if (only.length && !only.includes(w.id)) continue;
  const p = w.account === "learner" ? await learnerContext(n++) : await (await b.newContext({ baseURL: BASE, viewport: { width: VW, height: VH }, deviceScaleFactor: 1.5, reducedMotion: "reduce", extraHTTPHeaders: { "cf-connecting-ip": `10.77.1.${n++}` } })).newPage();
  const dir = `public/social/walkthroughs/${w.id}`;
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const steps = [];
  for (const [i, s] of w.steps.entries()) {
    for (const a of s.do ?? []) await act(p, a);
    await p.waitForLoadState("networkidle").catch(() => {});
    await p.waitForTimeout(350);
    await p.mouse.move(VW - 2, VH - 2); // no hover states in the capture
    const target = await box(p, s.target);
    if (s.target && !target) await p.screenshot({ path: "walkthrough-fail.png" });
    if (s.target && !target) throw new Error(`${w.id}/${s.id}: target not found: ${s.target}`);
    let zoom = null;
    if (s.zoom === "target") zoom = target;
    else if (typeof s.zoom === "string" && s.zoom !== "full") { zoom = await box(p, s.zoom); if (!zoom) throw new Error(`${w.id}/${s.id}: zoom not found: ${s.zoom}`); }
    else if (s.zoom && typeof s.zoom === "object") zoom = s.zoom;
    const img = `${String(i + 1).padStart(2, "0")}.jpg`;
    await p.screenshot({ path: `${dir}/${img}`, type: "jpeg", quality: 80 });
    steps.push({ id: s.id, img: `/social/walkthroughs/${w.id}/${img}`, target, zoom });
    console.log(`${w.id} ${i + 1}/${w.steps.length} ${s.id}`);
  }
  captures[w.id] = { vw: VW, vh: VH, capturedAt: new Date().toISOString().slice(0, 10), steps };
  await p.context().close();
}
await b.close();
writeFileSync(OUT_JSON, JSON.stringify(captures, null, 2) + "\n");
console.log(`Wrote ${OUT_JSON}`);
