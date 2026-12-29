import { chromium } from "playwright";
const out = "/tmp/claude-0/s/620359156840/scratchpad/soc/";
const b = await chromium.launch();
const ctx = await b.newContext({ baseURL: "http://localhost:4450", viewport: { width: 1440, height: 1000 }, storageState: ".playwright-auth/admin.json" });
const p = await ctx.newPage();
p.on("pageerror", (e) => console.log("PAGEERR", e.message));
p.on("console", (m) => { if (m.type() === "error") console.log("CONSOLE", m.text()); });
const cases = [["linkedin","informative","carousel"],["instagram","fees","static"],["x","credibility","static"],["instagram","benefits","video"],["linkedin","awareness","carousel"],["facebook","work","story"],["linkedin","blog","carousel"]];
for (const [pl,ty,fo] of cases) {
  await p.goto(`/admin/social?platform=${pl}&type=${ty}&format=${fo}&v=0`);
  await p.waitForTimeout(2500);
  const err = await p.locator("[data-testid=social-error]").count();
  if (err) { console.log(pl,ty,fo,"ERROR", await p.locator("[data-testid=social-error]").innerText()); continue; }
  const n = await p.locator("canvas").count();
  for (let i = 0; i < Math.min(n, 6); i++) {
    const data = await p.locator("canvas").nth(i).evaluate((c) => c.toDataURL("image/jpeg", 0.8));
    (await import("fs")).writeFileSync(`${out}${pl}-${ty}-${fo}-${i}.jpg`, Buffer.from(data.split(",")[1], "base64"));
  }
  console.log(pl,ty,fo,"canvases",n);
}
await p.screenshot({ path: out + "page.png" });
await b.close();
