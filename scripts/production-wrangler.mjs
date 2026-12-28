#!/usr/bin/env node
/**
 * Writes wrangler configs for a production deploy where `cf deploy` and Cloudflare's static-asset
 * upload cannot authenticate (e.g. behind a proxy). Mirrors cloudflare.config.ts and uses the same
 * two-Worker split as the preview (scripts/preview-inline-assets.mjs): a static-files Worker and the
 * app Worker, joined by a service binding named STATIC.
 * Usage:
 *   ADMIN_EMAILS=a@b,c@d npm run build
 *   node scripts/preview-inline-assets.mjs
 *   PROD_D1_ID=<ala-db id> ADMIN_EMAILS=a@b,c@d [PROD_R2=1] node scripts/production-wrangler.mjs
 *   npx wrangler deploy -c .cloudflare/wrangler.production-static.json
 *   npx wrangler deploy -c .cloudflare/wrangler.production.json
 * Secrets (RESEND_API_KEY and RESEND_WEBHOOK_SECRET for the newsletter only, STRIPE_*, ANALYTICS_SALT, CRON_SECRET, TURNSTILE_SECRET_KEY) are set in the
 * dashboard and are kept by wrangler deploy.
 */
import { writeFileSync, existsSync } from "node:fs";

const root = new URL("../.cloudflare/", import.meta.url).pathname;
const d1 = process.env.PROD_D1_ID;
const admins = process.env.ADMIN_EMAILS ?? "";
if (!d1) { console.error("Set PROD_D1_ID to the ala-db database id."); process.exit(1); }
if (!admins || /@example\.com\b/i.test(admins)) { console.error("Set ADMIN_EMAILS to the real administrator addresses."); process.exit(1); }
const out = root + "output/v1/workers/default";
if (!existsSync(out + "/bundle/preview-entry.mjs") || !existsSync(root + "preview-static/static-entry.mjs")) {
  console.error("Run the production build, then node scripts/preview-inline-assets.mjs, first."); process.exit(1);
}

writeFileSync(root + "wrangler.production-static.json", JSON.stringify({
  name: "academy-legal-assistants-static",
  main: root + "preview-static/static-entry.mjs",
  base_dir: root + "preview-static",
  no_bundle: true,
  find_additional_modules: true,
  rules: [
    { type: "Text", globs: ["_static/**/*.css", "_static/**/*.js", "_static/**/*.svg", "_static/**/*.xml", "_static/**/*.txt", "_static/**/*.json"] },
    { type: "Data", globs: ["_static/**/*.woff2", "_static/**/*.png", "_static/**/*.webp", "_static/**/*.jpg", "_static/**/*.ico"] },
  ],
  compatibility_date: "2026-12-01",
  compatibility_flags: ["nodejs_compat"],
  workers_dev: false,
  preview_urls: false,
}, null, 1));

writeFileSync(root + "wrangler.production.json", JSON.stringify({
  name: "academy-legal-assistants",
  main: out + "/bundle/preview-entry.mjs",
  // Run next to the D1 database rather than next to each visitor: pages make several queries, and
  // each one is a round trip. Cloudflare moves the Worker only where that is measurably faster.
  placement: { mode: "smart" },
  base_dir: out + "/bundle",
  no_bundle: true,
  find_additional_modules: true,
  rules: [{ type: "ESModule", globs: ["**/*.mjs"] }],
  compatibility_date: "2026-12-01",
  compatibility_flags: ["nodejs_compat"],
  workers_dev: false,
  preview_urls: false,
  services: [{ binding: "STATIC", service: "academy-legal-assistants-static" }],
  triggers: { crons: ["17 3 * * *", "23 * * * *"] },
  d1_databases: [{ binding: "DB", database_name: "ala-db", database_id: d1 }],
  send_email: [{ name: "EMAIL", allowed_sender_addresses: ["hello@academyoflegalassistants.com"] }],
  ...(process.env.PROD_R2 === "1" ? { r2_buckets: [{ binding: "FILES", bucket_name: "ala-files" }] } : {}),
  vars: {
    ENVIRONMENT: "production",
    APP_URL: "https://academyoflegalassistants.com",
    EMAIL_PROVIDER: "cloudflare",
    EMAIL_FROM: "Academy of Legal Assistants <hello@academyoflegalassistants.com>",
    // ALA Briefing editions go through Resend from this address (news.academyoflegalassistants.com is the domain
    // verified in Resend); replies go to the Academy's hello@ inbox on the main domain.
    NEWSLETTER_EMAIL_FROM: "Academy of Legal Assistants <hello@news.academyoflegalassistants.com>",
    NEWSLETTER_REPLY_TO: "hello@academyoflegalassistants.com",
    PAYMENTS_MODE: "stripe",
    ADMIN_EMAILS: admins,
    TURNSTILE_SITE_KEY: "0x4AAAAAAHDkvMiGMhGghIL3", // public site key (shown in page HTML); the secret is a Worker secret
  },
}, null, 1));
console.log("Wrote .cloudflare/wrangler.production-static.json and wrangler.production.json" + (process.env.PROD_R2 === "1" ? " (with R2)" : " (without R2)"));
