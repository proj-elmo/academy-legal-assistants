#!/usr/bin/env node
/**
 * Preview deploys only. Packs the static assets into the Worker bundle and wraps the entry so the
 * Worker serves them itself, for environments where the separate Workers Static Assets upload
 * cannot be used. Run after `astro build --mode preview`; deploy with wrangler using `preview-entry.mjs`.
 *
 * Newsreader's Vietnamese and Latin Extended subsets are left out to stay under the 3 MB free-plan limit;
 * browsers only request them for characters English text does not use.
 */
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative, extname } from "node:path";

const root = new URL("../.cloudflare/output/v1/workers/default/", import.meta.url).pathname;
const assets = join(root, "assets");
const bundle = join(root, "bundle");
const staticDir = join(bundle, "_static");
const SKIP = /(vietnamese|latin-ext)|^_headers$/;

const walk = (d) => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));
rmSync(staticDir, { recursive: true, force: true });
mkdirSync(staticDir, { recursive: true });

const TYPES = {
  ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".svg": "image/svg+xml",
  ".xml": "application/xml; charset=utf-8", ".txt": "text/plain; charset=utf-8", ".woff2": "font/woff2", ".png": "image/png",
};
const files = walk(assets).map((f) => relative(assets, f)).filter((f) => !SKIP.test(f.split("/").pop()));
const lines = [];
const map = [];
files.forEach((f, i) => {
  const ext = extname(f);
  if (!TYPES[ext]) throw new Error(`No content type for ${f}`);
  // Text assets keep a .txt-free name but are imported through wrangler "Text"/"Data" rules by extension.
  const target = join(staticDir, f);
  mkdirSync(join(target, ".."), { recursive: true });
  cpSync(join(assets, f), target);
  lines.push(`import a${i} from "./_static/${f}";`);
  map.push(`  ["/${f}", [a${i}, ${JSON.stringify(TYPES[ext])}]],`);
});

writeFileSync(join(bundle, "preview-entry.mjs"), `${lines.join("\n")}
import worker from "./entry.mjs";

const FILES = new Map([
${map.join("\n")}
]);

function serve(pathname) {
  const hit = FILES.get(pathname);
  if (!hit) return null;
  const immutable = pathname.startsWith("/_astro/");
  return new Response(hit[0], { headers: {
    "content-type": hit[1],
    "cache-control": immutable ? "public, max-age=31536000, immutable" : "public, max-age=3600",
    "x-content-type-options": "nosniff",
  } });
}

const ASSETS = { fetch: async (input) => {
  const url = new URL(typeof input === "string" ? input : input.url);
  return serve(url.pathname) ?? new Response("Not found", { status: 404 });
} };

export default {
  async fetch(request, env, ctx) {
    if (request.method === "GET" || request.method === "HEAD") {
      const hit = serve(new URL(request.url).pathname);
      if (hit) return hit;
    }
    return worker.fetch(request, { ...env, ASSETS }, ctx);
  },
  async scheduled(event, env, ctx) {
    return worker.scheduled?.(event, { ...env, ASSETS }, ctx);
  },
};
`);
const size = files.reduce((n, f) => n + statSync(join(assets, f)).size, 0);
console.log(`Inlined ${files.length} assets (${(size / 1024).toFixed(0)} KiB) into bundle/preview-entry.mjs`);
