#!/usr/bin/env node
/**
 * Editorial copy linter. Flags writing patterns that BRAND_VOICE.md discourages; it never rewrites.
 *
 *   node scripts/lint-copy.mjs                 # all public copy (pages, components, layouts, emails, Insights, content)
 *   node scripts/lint-copy.mjs src/pages/index.astro content/insights/articles
 *   node scripts/lint-copy.mjs --min warn      # hide "info" findings
 *   node scripts/lint-copy.mjs --json          # machine-readable
 *   node scripts/lint-copy.mjs --strict        # exit 1 when any "error" finding remains
 *   node scripts/lint-copy.mjs --summary       # counts per rule and per file only
 *
 * Rules live in src/lib/engine/copy-lint.ts (shared with the Insights pre-publication checks).
 * Suppress a finding on one line with a trailing comment containing `copy-lint-ignore` (with a reason).
 */
import { build } from "esbuild";
import { readFileSync, readdirSync, statSync, mkdtempSync } from "node:fs";
import { join, relative, extname } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";

const root = new URL("..", import.meta.url).pathname;
const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const minIdx = args.indexOf("--min");
const min = minIdx >= 0 ? args[minIdx + 1] : "info";
const paths = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--min");

const out = join(mkdtempSync(join(tmpdir(), "copylint-")), "copy-lint.mjs");
await build({ entryPoints: [join(root, "src/lib/engine/copy-lint.ts")], bundle: true, format: "esm", platform: "node", outfile: out, logLevel: "silent" });
const L = await import(pathToFileURL(out).href);

const DEFAULT = ["src/pages", "src/components", "src/layouts", "src/lib/server/email.ts", "src/lib/server/settings.ts", "content/insights/articles", "content"];
const EXCLUDE = [/\/admin(\/|\.)/, /\/admin-partners\//, /\/api\//, /\/dev\//, /\.test\./, /node_modules/, /content\/insights\/architecture\.json/];
const EXT = new Set([".astro", ".md", ".ts", ".json"]);

function walk(p, acc) {
  const abs = join(root, p);
  let st; try { st = statSync(abs); } catch { return acc; }
  if (st.isDirectory()) { for (const f of readdirSync(abs)) walk(join(p, f), acc); return acc; }
  if (!EXT.has(extname(abs)) || EXCLUDE.some((r) => r.test("/" + p))) return acc;
  // content/ JSON is linted through its string values only; skip the Insights articles here when walking content/ (handled as markdown).
  acc.add(p);
  return acc;
}
const files = [...(paths.length ? paths : DEFAULT).reduce((acc, p) => walk(p, acc), new Set())].sort();

/** Strings worth linting from a JSON content file: every string value of 4+ words. */
function jsonProse(src) {
  const lines = [];
  const re = /"(?:[^"\\]|\\.)*"\s*:\s*"((?:[^"\\]|\\.){20,})"/g;
  let m;
  const blank = src.replace(/[^\n]/g, " ").split("");
  while ((m = re.exec(src))) {
    const val = m[1];
    if (val.split(" ").length < 4) continue;
    const start = m.index + m[0].lastIndexOf(val);
    let decoded; try { decoded = JSON.parse(`"${val}"`); } catch { decoded = val; }
    for (let i = 0; i < val.length; i++) blank[start + i] = i < decoded.length ? (decoded[i] === "\n" ? " " : decoded[i]) : " ";
    lines.push(val);
  }
  return blank.join("");
}

const rank = { info: 0, warn: 1, error: 2 };
const results = [];
const docs = [];
for (const f of files) {
  const src = readFileSync(join(root, f), "utf8");
  const srcLines = src.split("\n");
  let findings = [];
  if (f.endsWith(".md")) {
    const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(src);
    let title;
    let body = src;
    if (m) {
      try { const fm = JSON.parse(m[1]); title = fm.title; } catch { /* not JSON front matter */ }
      body = m[1].replace(/[^\n]/g, " ") + "\n    \n" + m[2];
      const fmFindings = L.lintCopy(jsonProse(m[1]), { kind: "text", skip: ["duplicate-heading"] });
      findings.push(...fmFindings);
    }
    findings.push(...L.lintCopy(body, { kind: "markdown", articleTitle: f.includes("content/insights/articles/") && !f.endsWith("editorial-standards.md") ? title : undefined }));
    docs.push({ name: f, text: L.proseOnly(m ? m[2] : src, "markdown"), src: m ? m[2] : src, kind: "markdown" });
  } else if (f.endsWith(".json")) {
    findings = L.lintCopy(jsonProse(src), { kind: "text", skip: ["duplicate-heading"] });
  } else if (f.endsWith(".ts")) {
    // TS: lint string literals and template literals only.
    findings = L.lintCopy(src, { kind: "code", skip: ["duplicate-heading"] });
  } else {
    findings = L.lintCopy(src, { kind: "markup" });
    docs.push({ name: f, text: L.proseOnly(src, "markup"), src, kind: "markup" });
  }
  findings = findings.filter((x) => rank[x.severity] >= rank[min] && !/copy-lint-ignore/.test(srcLines[x.line - 1] ?? ""));
  if (findings.length) results.push({ file: f, findings });
}

const repeatedS = L.repeatedSentences(docs.map((d) => ({ name: d.name, text: d.text })), 3);
const repeatedH = L.repeatedHeadings(docs, 4).filter((h) => !/^(faq|frequently asked questions|related|sources|further reading|key takeaways)$/i.test(h.heading));

if (flag("--json")) {
  console.log(JSON.stringify({ results, repeatedSentences: repeatedS, repeatedHeadings: repeatedH }, null, 1));
} else {
  const byRule = {};
  for (const r of results) for (const x of r.findings) byRule[`${x.severity} ${x.rule}`] = (byRule[`${x.severity} ${x.rule}`] ?? 0) + 1;
  if (!flag("--summary")) {
    for (const r of results) {
      console.log(`\n${relative(root, join(root, r.file))}`);
      for (const x of r.findings.sort((a, b) => a.line - b.line)) console.log(`  ${String(x.line).padStart(4)}  ${x.severity.padEnd(5)} ${x.rule.padEnd(20)} ${x.message}\n        … ${x.excerpt.slice(0, 140)}`);
    }
    if (repeatedS.length) { console.log("\nSentences repeated on 3+ pages:"); for (const r of repeatedS.slice(0, 30)) console.log(`  (${r.docs.length}) ${r.sentence.slice(0, 120)}`); }
    if (repeatedH.length) { console.log("\nHeadings repeated on 4+ pages:"); for (const r of repeatedH.slice(0, 30)) console.log(`  (${r.docs.length}) ${r.heading}`); }
  } else {
    for (const r of results) console.log(`${String(r.findings.length).padStart(4)}  ${r.file}`);
  }
  console.log("\nTotals by rule:");
  for (const [k, v] of Object.entries(byRule).sort((a, b) => b[1] - a[1])) console.log(`  ${String(v).padStart(5)}  ${k}`);
  console.log(`\n${files.length} files scanned, ${results.reduce((a, r) => a + r.findings.length, 0)} findings.`);
}
const errors = results.reduce((a, r) => a + r.findings.filter((x) => x.severity === "error").length, 0);
if (flag("--strict") && errors) process.exit(1);
