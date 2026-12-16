import { first, run } from "./db";
import { getEnv } from "./env";
import { sha256Hex } from "./crypto";

export function clientIp(request: Request): string {
  return request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "0.0.0.0";
}

export async function ipHash(request: Request): Promise<string> {
  return (await sha256Hex(`${getEnv().ANALYTICS_SALT || "ala"}|ip|${clientIp(request)}`)).slice(0, 24);
}

/**
 * Fixed-window rate limiter stored in D1. Returns true when the action is allowed.
 * Keys combine the action and a hashed identifier (IP or email) — never raw personal data.
 */
export async function rateLimit(key: string, limit: number, windowSeconds: number): Promise<boolean> {
  const nowS = Math.floor(Date.now() / 1000);
  const windowStart = nowS - (nowS % windowSeconds);
  const row = await first<{ count: number }>(
    `INSERT INTO rate_limits (key, count, window_start) VALUES (?, 1, ?)
     ON CONFLICT(key) DO UPDATE SET
       count = CASE WHEN rate_limits.window_start < excluded.window_start THEN 1 ELSE rate_limits.count + 1 END,
       window_start = excluded.window_start
     RETURNING count`,
    key, windowStart,
  );
  return (row?.count ?? 1) <= limit;
}

export async function limitByIp(request: Request, action: string, limit: number, windowSeconds: number) {
  return rateLimit(`${action}:${await ipHash(request)}`, limit, windowSeconds);
}

/** Cloudflare Turnstile bot protection. Skipped (allowed) when no secret is configured. */
export async function verifyTurnstile(token: string | null | undefined, request: Request): Promise<boolean> {
  const secret = getEnv().TURNSTILE_SECRET_KEY;
  if (!secret) return true;
  if (!token) return false;
  const body = new FormData();
  body.append("secret", secret);
  body.append("response", token);
  body.append("remoteip", clientIp(request));
  try {
    const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body });
    const j = (await r.json()) as { success?: boolean };
    return !!j.success;
  } catch {
    return false;
  }
}

export async function audit(actor: string | null, action: string, target: string | null, detail?: unknown, request?: Request) {
  await run(
    "INSERT INTO audit_log (actor_user_id, action, target, detail_json, ip_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    actor, action, target, detail === undefined ? null : JSON.stringify(detail), request ? await ipHash(request) : null, Date.now(),
  );
}

export async function raiseAlert(kind: string, severity: "info" | "warning" | "critical", message: string, detail?: unknown) {
  // De-duplicate identical unacknowledged alerts raised within 24 hours.
  const existing = await first("SELECT id FROM alerts WHERE kind = ? AND message = ? AND acknowledged_at IS NULL AND created_at > ?", kind, message, Date.now() - 86_400_000);
  if (existing) return;
  await run("INSERT INTO alerts (kind, severity, message, detail_json, created_at) VALUES (?, ?, ?, ?, ?)", kind, severity, message, detail ? JSON.stringify(detail) : null, Date.now());
}

export function isValidEmail(e: string): boolean {
  return /^[^\s@<>()]{1,64}@[^\s@<>()]{1,190}\.[a-z]{2,}$/i.test(e) && e.length <= 254;
}

export function clean(s: unknown, max = 500): string {
  return String(s ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim().slice(0, max);
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/** Only allow same-site relative redirects. */
export function safeRedirect(r: string | null | undefined, fallback = "/dashboard"): string {
  if (!r || !r.startsWith("/") || r.startsWith("//") || r.includes("\\")) return fallback;
  return r;
}
