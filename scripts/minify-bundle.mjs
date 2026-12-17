#!/usr/bin/env node
/**
 * Minifies the built Worker modules in place (the server build is not minified by Astro,
 * and the preview/production deploy uploads modules unbundled). Keeps the Worker inside
 * the platform's script size limit. Run after `astro build`, before deploying.
 */
import { readdirSync, readFileSync, writeFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { transform } from "esbuild";

const dir = new URL("../.cloudflare/output/v1/workers/default/bundle/", import.meta.url).pathname;
const files = [];
(function walk(d) {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (p.endsWith(".mjs")) files.push(p);
  }
})(dir);
let before = 0, after = 0;
for (const f of files) {
  const src = readFileSync(f, "utf8");
  const out = await transform(src, { loader: "js", format: "esm", minify: true, target: "es2022", legalComments: "none" });
  before += src.length; after += out.code.length;
  writeFileSync(f, out.code);
}
console.log(`Minified ${files.length} modules: ${(before / 1024).toFixed(0)} KiB -> ${(after / 1024).toFixed(0)} KiB`);
