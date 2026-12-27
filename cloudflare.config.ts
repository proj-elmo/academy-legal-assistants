import { bindings, defineConfig, triggers } from "cf/config";

// Cloudflare configuration for the Academy of Legal Assistants Worker.
// See DEPLOYMENT.md. Secrets are set with `cf secrets put <NAME>` (or in the dashboard);
// for local development put them in `.dev.vars` (see `.dev.vars.example`).
// Three modes:
//   development (default for `astro dev`): local D1/R2, emails logged, mock payments.
//   preview (`npm run deploy:preview`): a password-protected review site on workers.dev with its own
//     database and bucket, mock payments, emails shown on screen, and admin preview tools. Set ADMIN_EMAILS
//     in your shell when deploying and the PREVIEW_PASSWORD secret once (see docs/DEPLOYMENT.md).
//   production (`npm run deploy`): live configuration. Never deploy this without founder approval.
export default defineConfig((ctx) => {
  const preview = ctx.mode === "preview";
  const production = ctx.mode === "production";
  // Production must name its real administrators: the placeholder would leave the live site with no admin.
  if (production && (!process.env.ADMIN_EMAILS || /@example\.com\b/i.test(process.env.ADMIN_EMAILS))) {
    throw new Error("Set ADMIN_EMAILS to the real administrator addresses before a production build (see docs/LAUNCH_RUNBOOK.md).");
  }
  return {
  worker: {
    name: preview ? "academy-legal-assistants-preview" : "academy-legal-assistants",
    compatibilityDate: "2026-12-01",
    compatibilityFlags: ["nodejs_compat"],
    entrypoint: "./src/worker.ts",
    // Daily housekeeping: reminders, badge expiry, backups, usage alerts (03:17 UTC).
    triggers: [triggers.scheduled({ schedule: "17 3 * * *" }), triggers.scheduled({ schedule: "23 * * * *" })],
    env: {
      DB: bindings.d1({ name: preview ? "ala-db-preview" : "ala-db" }),
      // R2 is optional on preview (PREVIEW_R2=1 to bind it) so a preview works before R2 is enabled on the account.
      ...(!preview || process.env.PREVIEW_R2 === "1" ? { FILES: bindings.r2({ name: preview ? "ala-files-preview" : "ala-files" }) } : {}),
      ENVIRONMENT: bindings.text(production ? "production" : preview ? "preview" : "development"),
      // Empty on preview: links are built from the address the site is visited at.
      APP_URL: bindings.text(production ? "https://academyoflegalassistants.com" : preview ? "" : "http://localhost:4321"),
      // Production sends through Cloudflare Email Service (the EMAIL binding); Resend stays a dormant
      // fallback that is used only if RESEND_API_KEY is set. Other modes log emails for testing.
      EMAIL_PROVIDER: bindings.text(production ? "cloudflare" : "log"),
      ...(production ? { EMAIL: bindings.sendEmail({ allowedSenderAddresses: ["hello@academyoflegalassistants.com"] }) } : {}),
      EMAIL_FROM: bindings.text("Academy of Legal Assistants <hello@academyoflegalassistants.com>"),
      PAYMENTS_MODE: bindings.text(production ? "stripe" : "mock"),
      ADMIN_EMAILS: bindings.text(process.env.ADMIN_EMAILS || "admin@example.com"),
      TURNSTILE_SITE_KEY: bindings.text(""),
      RESEND_API_KEY: bindings.secret(),
      STRIPE_SECRET_KEY: bindings.secret(),
      STRIPE_WEBHOOK_SECRET: bindings.secret(),
      TURNSTILE_SECRET_KEY: bindings.secret(),
      ANALYTICS_SALT: bindings.secret(),
      CRON_SECRET: bindings.secret(),
      REPORTS_API_TOKEN: bindings.secret(),
      ...(preview ? { PREVIEW_PASSWORD: bindings.secret() } : {}),
    },
  },
  };
});
