#!/usr/bin/env node
/**
 * Writes the two wrangler configs for a split preview deploy (see scripts/preview-inline-assets.mjs).
 * Usage: PREVIEW_D1_ID=<uuid> ADMIN_EMAILS=a@b.c node scripts/preview-wrangler.mjs
 * Then:  npx wrangler deploy -c .cloudflare/wrangler.preview-static.json
 *        npx wrangler deploy -c .cloudflare/wrangler.preview-app.json
 */
import { writeFileSync } from "node:fs";

const root = new URL("../.cloudflare/", import.meta.url).pathname;
const d1 = process.env.PREVIEW_D1_ID;
if (!d1) { console.error("Set PREVIEW_D1_ID to the ala-db-preview database id."); process.exit(1); }
const name = "academy-legal-assistants-preview";
const common = { compatibility_date: "2026-12-01", compatibility_flags: ["nodejs_compat"], no_bundle: true, find_additional_modules: true, workers_dev: true, preview_urls: false };

writeFileSync(root + "wrangler.preview-static.json", JSON.stringify({
  ...common,
  name: `${name}-static`,
  main: root + "preview-static/static-entry.mjs",
  base_dir: root + "preview-static",
  rules: [
    { type: "Text", globs: ["_static/**/*.css", "_static/**/*.js", "_static/**/*.svg", "_static/**/*.xml", "_static/**/*.txt", "_static/**/*.json"] },
    { type: "Data", globs: ["_static/**/*.woff2", "_static/**/*.png", "_static/**/*.webp", "_static/**/*.jpg", "_static/**/*.ico"] },
  ],
  workers_dev: false,
}, null, 1));

const bundle = root + "output/v1/workers/default/bundle";
writeFileSync(root + "wrangler.preview-app.json", JSON.stringify({
  ...common,
  name,
  main: bundle + "/preview-entry.mjs",
  base_dir: bundle,
  rules: [{ type: "ESModule", globs: ["**/*.mjs"] }],
  triggers: { crons: ["17 3 * * *", "23 * * * *"] },
  services: [{ binding: "STATIC", service: `${name}-static` }],
  d1_databases: [{ binding: "DB", database_name: "ala-db-preview", database_id: d1 }],
  vars: {
    ENVIRONMENT: "preview", APP_URL: "", EMAIL_PROVIDER: "log",
    EMAIL_FROM: "Academy of Legal Assistants <hello@academyoflegalassistants.com>",
    PAYMENTS_MODE: process.env.PREVIEW_PAYMENTS_MODE === "stripe" ? "stripe" : "mock", ADMIN_EMAILS: process.env.ADMIN_EMAILS || "admin@example.com", TURNSTILE_SITE_KEY: "",
  },
}, null, 1));
console.log("Wrote .cloudflare/wrangler.preview-static.json and .cloudflare/wrangler.preview-app.json");
