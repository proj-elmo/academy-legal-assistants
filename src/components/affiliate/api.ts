/**
 * Shared guard and response helpers for /api/affiliate/* routes.
 * The caller must be signed in (same-origin enforced by apiUser) and own an affiliate account;
 * administrators viewing an affiliate read-only cannot act on its behalf.
 */
import type { APIContext } from "astro";
import { apiUser, bad, flash, json } from "~/lib/web/http";
import { affiliateFor, type PartnerRow } from "~/lib/server/partners";
import type { SessionUser } from "~/lib/server/auth";

export async function apiAffiliate(ctx: APIContext, o: { requireActive?: boolean } = {}): Promise<{ user: SessionUser; partner: PartnerRow } | Response> {
  const u = apiUser(ctx);
  if (u instanceof Response) return u;
  const partner = await affiliateFor(u.id);
  if (!partner) return bad("No affiliate account", 403);
  if ((o.requireActive ?? true) && partner.status !== "active") return bad("Your affiliate account is not active", 403);
  return { user: u, partner };
}

const wantsJson = (ctx: APIContext) =>
  (ctx.request.headers.get("content-type") ?? "").includes("application/json") || (ctx.request.headers.get("accept") ?? "").includes("application/json");

/** JSON for fetch callers; flash and redirect back for plain form posts. */
export function reply(ctx: APIContext, back: string, r: { ok: true; message: string; data?: Record<string, unknown> } | { ok: false; error: string; status?: number }) {
  if (wantsJson(ctx)) return r.ok ? json({ ok: true, message: r.message, ...(r.data ?? {}) }) : bad(r.error, r.status ?? 400);
  flash(ctx, r.ok ? r.message : r.error, r.ok ? "ok" : "bad");
  return ctx.redirect(back, 303);
}
