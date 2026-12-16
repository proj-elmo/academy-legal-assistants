import { bindings, defineConfig, triggers } from "cf/config";

// Cloudflare configuration for the Academy of Legal Assistants Worker.
// See DEPLOYMENT.md. Secrets are set with `cf secrets put <NAME>` (or in the dashboard);
// for local development put them in `.dev.vars` (see `.dev.vars.example`).
export default defineConfig((ctx) => ({
  worker: {
    name: "academy-legal-assistants",
    compatibilityDate: "2026-12-01",
    compatibilityFlags: ["nodejs_compat"],
    entrypoint: "./src/worker.ts",
    // Daily housekeeping: reminders, badge expiry, backups, usage alerts (03:17 UTC).
    triggers: [triggers.scheduled({ schedule: "17 3 * * *" })],
    env: {
      DB: bindings.d1({ name: "ala-db" }),
      FILES: bindings.r2({ name: "ala-files" }),
      ENVIRONMENT: bindings.text(ctx.mode === "production" ? "production" : "development"),
      APP_URL: bindings.text(ctx.mode === "production" ? "https://academyoflegalassistants.com" : "http://localhost:4321"),
      EMAIL_PROVIDER: bindings.text(ctx.mode === "production" ? "resend" : "log"),
      EMAIL_FROM: bindings.text("Academy of Legal Assistants <hello@academyoflegalassistants.com>"),
      PAYMENTS_MODE: bindings.text(ctx.mode === "production" ? "stripe" : "mock"),
      ADMIN_EMAILS: bindings.text("admin@example.com"),
      TURNSTILE_SITE_KEY: bindings.text(""),
      RESEND_API_KEY: bindings.secret(),
      STRIPE_SECRET_KEY: bindings.secret(),
      STRIPE_WEBHOOK_SECRET: bindings.secret(),
      TURNSTILE_SECRET_KEY: bindings.secret(),
      ANALYTICS_SALT: bindings.secret(),
      CRON_SECRET: bindings.secret(),
    },
  },
}));
