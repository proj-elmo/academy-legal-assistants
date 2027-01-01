import { env as cfEnv } from "cloudflare:workers";

export interface AppEnv {
  DB: D1Database;
  /** Optional on preview deployments where R2 is not enabled: photo uploads are then unavailable. */
  FILES?: R2Bucket;
  ENVIRONMENT: string;
  APP_URL: string;
  EMAIL_PROVIDER: string;
  EMAIL_FROM: string;
  PAYMENTS_MODE: string;
  ADMIN_EMAILS: string;
  TURNSTILE_SITE_KEY?: string;
  /** Resend key: sends ALA Briefing editions only (transactional email uses Cloudflare). */
  RESEND_API_KEY?: string;
  /** Svix signing secret for Resend webhooks (bounces and complaints on newsletter mail). */
  RESEND_WEBHOOK_SECRET?: string;
  /** From address for ALA Briefing editions, on the domain verified in Resend. Defaults to EMAIL_FROM. */
  NEWSLETTER_EMAIL_FROM?: string;
  NEWSLETTER_REPLY_TO?: string;
  /** Cloudflare Email Service send binding (production, EMAIL_PROVIDER=cloudflare). */
  EMAIL?: { send(message: Record<string, unknown>): Promise<{ messageId?: string }> };
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  TURNSTILE_SECRET_KEY?: string;
  ANALYTICS_SALT?: string;
  CRON_SECRET?: string;
  REPORTS_API_TOKEN?: string;
  /** Google service account key (the downloaded JSON file's contents), with read access to Search Console. */
  GSC_SERVICE_ACCOUNT_JSON?: string;
  GSC_OAUTH_CLIENT_ID?: string;
  GSC_OAUTH_CLIENT_SECRET?: string;
  /** Preview deployments only: password for the site-wide HTTP Basic gate. */
  PREVIEW_PASSWORD?: string;
}

export function getEnv(): AppEnv {
  return cfEnv as unknown as AppEnv;
}

export const isProduction = () => getEnv().ENVIRONMENT === "production";
/** True when email really goes out (Cloudflare Email Service or Resend), rather than being logged for testing. */
export const sendsRealEmail = () => ["cloudflare", "resend"].includes(getEnv().EMAIL_PROVIDER);
/** A password-protected review deployment: mock payments, emails shown on screen, preview tools for admins. */
export const isPreview = () => getEnv().ENVIRONMENT === "preview";

let requestOrigin = "";
/** Set by the middleware so links (e.g. magic links) work on a preview URL with no APP_URL configured. */
export function rememberOrigin(origin: string) { requestOrigin = origin; }

export function appUrl(path = "/"): string {
  const base = (getEnv().APP_URL || requestOrigin || "http://localhost:4321").replace(/\/$/, "");
  return base + (path.startsWith("/") ? path : `/${path}`);
}

export function adminEmails(): string[] {
  return (getEnv().ADMIN_EMAILS || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}
