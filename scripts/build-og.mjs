// Renders public/brand/og.png (1200×630) from HTML using the pre-installed Chromium.
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
const emblem = readFileSync("public/brand/emblem.svg", "utf8");
const font = (f) => "data:font/woff2;base64," + readFileSync(`public/fonts/${f}`).toString("base64");
const html = `<!doctype html><html><head><style>
@font-face{font-family:GSN;src:url(${font("GillSansNova-Book.woff2")});font-weight:400}@font-face{font-family:GSN;src:url(${font("GillSansNova-SemiBold.woff2")});font-weight:600}
body{margin:0;width:1200px;height:630px;background:#14261F;font-family:GSN,sans-serif;color:#F7F3EA;position:relative;overflow:hidden}
.g{position:absolute;inset:0;background-image:radial-gradient(circle at 1px 1px,rgba(247,243,234,.07) 1px,transparent 0);background-size:22px 22px}
.e{position:absolute;right:90px;top:120px;width:390px;height:390px;opacity:.95}
.t{position:absolute;left:90px;top:150px;width:620px}
.k{font:600 18px GSN,Helvetica,Arial,sans-serif;letter-spacing:.24em;color:#D8C48E;text-transform:uppercase;display:flex;align-items:center;gap:16px}
.k:before{content:"";width:44px;height:2px;background:#B5933F}
h1{font-weight:400;font-size:74px;line-height:1.02;margin:26px 0 26px;letter-spacing:-.01em}
p{font:400 26px/1.45 GSN,Helvetica,Arial,sans-serif;color:#C9D2CD;margin:0}
.r{position:absolute;left:90px;right:90px;bottom:70px;border-top:1px solid rgba(181,147,63,.6);padding-top:20px;font:600 16px GSN,Helvetica,Arial,sans-serif;letter-spacing:.2em;color:#AEB8B2;text-transform:uppercase}
</style></head><body><div class="g"></div><div class="t"><div class="k">England &amp; Wales</div><h1>Academy of Legal Assistants</h1><p>Education, certification and verification for the people who keep legal practice running.</p></div><div class="e">${emblem}</div><div class="r">ALA Certified Legal Assistant</div></body></html>`;
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1200, height: 630 } });
await p.setContent(html);
await p.screenshot({ path: "public/brand/og.png" });
await b.close();
console.log("og.png written");
