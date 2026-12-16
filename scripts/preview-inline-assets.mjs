#!/usr/bin/env node
/**
 * Preview deploys only, for environments where Cloudflare's separate static-asset upload is
 * blocked (e.g. a proxy that rewrites its authorisation header).
 *
 * Splits the build into two Workers so each stays within the 3 MB free-plan limit:
 *   1. a static-files Worker (.cloudflare/preview-static/) that serves the built assets, and
 *   2. the app Worker (bundle/preview-entry.mjs), which forwards asset paths to (1) through a
 *      service binding named STATIC, and provides an ASSETS shim to the Astro adapter.
 *
 * Run after `astro build --mode preview`; deploy (1) first, then (2), each with wrangler.
 * Newsreader's Vietnamese and Latin Extended subsets are omitted: English text never requests them.
 */
import { cpSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative, extname } from "node:path";

const root = new URL("../.cloudflare/output/v1/workers/default/", import.meta.url).pathname;
const assets = join(root, "assets");
const bundle = join(root, "bundle");
const out = new URL("../.cloudflare/preview-static/", import.meta.url).pathname;
const SKIP = /(vietnamese|latin-ext)|^_headers$/;
const TYPES = {
  ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".svg": "image/svg+xml",
  ".xml": "application/xml; charset=utf-8", ".txt": "text/plain; charset=utf-8", ".woff2": "font/woff2", ".png": "image/png",
  ".webp": "image/webp", ".jpg": "image/jpeg", ".ico": "image/x-icon", ".json": "application/json",
};

const walk = (d) => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));
const files = walk(assets).map((f) => relative(assets, f)).filter((f) => !SKIP.test(f.split("/").pop()));

rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, "_static"), { recursive: true });
const imports = [];
const map = [];
files.forEach((f, i) => {
  const ext = extname(f);
  if (!TYPES[ext]) throw new Error(`No content type for ${f}`);
  mkdirSync(join(out, "_static", f, ".."), { recursive: true });
  cpSync(join(assets, f), join(out, "_static", f));
  imports.push(`import a${i} from "./_static/${f}";`);
  map.push(`  ["/${f}", [a${i}, ${JSON.stringify(TYPES[ext])}]],`);
});

// 1. Static-files Worker.
writeFileSync(join(out, "static-entry.mjs"), `${imports.join("\n")}

const FILES = new Map([
${map.join("\n")}
]);

export default {
  fetch(request) {
    const { pathname } = new URL(request.url);
    const hit = FILES.get(pathname);
    if (!hit) return new Response("Not found", { status: 404 });
    return new Response(hit[0], { headers: {
      "content-type": hit[1],
      "cache-control": pathname.startsWith("/_astro/") ? "public, max-age=31536000, immutable" : "public, max-age=3600",
      "x-content-type-options": "nosniff",
    } });
  },
};
`);

// 2. App Worker entry: forwards known asset paths to the STATIC service binding.
writeFileSync(join(bundle, "preview-entry.mjs"), `import worker from "./entry.mjs";

const PATHS = new Set(${JSON.stringify(files.map((f) => "/" + f))});

function withAssets(env) {
  const ASSETS = { fetch: (input) => {
    const url = new URL(typeof input === "string" ? input : input.url);
    return PATHS.has(url.pathname) ? env.STATIC.fetch(new Request(url)) : Promise.resolve(new Response("Not found", { status: 404 }));
  } };
  return { ...env, ASSETS };
}

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if ((request.method === "GET" || request.method === "HEAD") && PATHS.has(pathname)) return env.STATIC.fetch(request);
    return worker.fetch(request, withAssets(env), ctx);
  },
  async scheduled(event, env, ctx) {
    return worker.scheduled?.(event, withAssets(env), ctx);
  },
};
`);

const size = files.reduce((n, f) => n + statSync(join(assets, f)).size, 0);
console.log(`Static Worker: ${files.length} files (${(size / 1024).toFixed(0)} KiB) in .cloudflare/preview-static/; app entry: bundle/preview-entry.mjs`);
