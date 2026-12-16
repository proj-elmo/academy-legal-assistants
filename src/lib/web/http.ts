import type { APIContext, AstroGlobal } from "astro";
import type { SessionUser } from "~/lib/server/auth";
import { appUrl } from "~/lib/server/env";

type Ctx = APIContext | AstroGlobal;

export function json(data: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers } });
}
export const bad = (message: string, status = 400) => json({ ok: false, error: message }, status);

/** Same-origin check for state-changing JSON requests (Astro's checkOrigin covers form posts). */
export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  const host = new URL(request.url).origin;
  if (origin) return origin === host || origin === new URL(appUrl()).origin;
  const site = request.headers.get("sec-fetch-site");
  return !site || site === "same-origin" || site === "none";
}

export async function readBody(request: Request): Promise<Record<string, any>> {
  const ct = request.headers.get("content-type") ?? "";
  if (ct.includes("application/json")) {
    const text = await request.text();
    if (text.length > 200_000) throw new Error("too large");
    try { return JSON.parse(text || "{}"); } catch { return {}; }
  }
  const fd = await request.formData();
  const out: Record<string, any> = {};
  for (const [k, v] of fd.entries()) {
    if (k in out) out[k] = ([] as unknown[]).concat(out[k], v);
    else out[k] = v;
  }
  return out;
}

/** For API routes: returns the user or a Response to return early. */
export function apiUser(ctx: APIContext): SessionUser | Response {
  if (ctx.request.method !== "GET" && !sameOrigin(ctx.request)) return bad("Cross-origin request refused", 403);
  const u = ctx.locals.user;
  if (!u) return bad("Please sign in", 401);
  return u;
}
export function apiAdmin(ctx: APIContext): SessionUser | Response {
  const u = apiUser(ctx);
  if (u instanceof Response) return u;
  if (u.role !== "admin") return bad("Forbidden", 403);
  return u;
}

/** For pages: redirect to login if signed out. */
export function pageUser(Astro: AstroGlobal): SessionUser | Response {
  const u = Astro.locals.user;
  if (!u) return Astro.redirect("/login?next=" + encodeURIComponent(Astro.url.pathname + Astro.url.search));
  return u;
}
export function pageAdmin(Astro: AstroGlobal): SessionUser | Response {
  const u = pageUser(Astro);
  if (u instanceof Response) return u;
  if (u.role !== "admin") return new Response("Not found", { status: 404 });
  return u;
}

export function flash(ctx: Ctx, message: string, kind: "ok" | "bad" | "info" = "ok") {
  ctx.cookies.set("ala_flash", JSON.stringify({ m: message.slice(0, 300), k: kind }), { path: "/", maxAge: 60, httpOnly: true, sameSite: "lax" });
}
export function takeFlash(ctx: Ctx): { m: string; k: string } | null {
  const v = ctx.cookies.get("ala_flash")?.value;
  if (!v) return null;
  ctx.cookies.delete("ala_flash", { path: "/" });
  try { return JSON.parse(v); } catch { return null; }
}
