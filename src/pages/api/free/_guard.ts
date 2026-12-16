import type { APIContext } from "astro";
import { limitByIp } from "~/lib/server/security";
import { bad, sameOrigin } from "~/lib/web/http";

/**
 * The free-lesson endpoints are public (no sign-in), so each request is checked for same origin,
 * a small body and a per-IP rate limit. Returns a Response to send early, or null to continue.
 */
export async function guardFree(ctx: APIContext, action: string, limit: number, windowSeconds: number): Promise<Response | null> {
  if (!sameOrigin(ctx.request)) return bad("Cross-origin request refused", 403);
  const len = Number(ctx.request.headers.get("content-length") ?? 0);
  if (len > 8_000) return bad("Request too large", 413);
  if (!(await limitByIp(ctx.request, `free-${action}`, limit, windowSeconds))) return bad("Too many requests. Please wait a moment and try again.", 429);
  return null;
}

export async function smallJson(request: Request): Promise<Record<string, unknown>> {
  const text = await request.text();
  if (text.length > 8_000) throw new Error("too large");
  try {
    const v = JSON.parse(text || "{}");
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}
