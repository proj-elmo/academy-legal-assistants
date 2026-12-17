import type { APIRoute } from "astro";
import { apiUser, flash, json, readBody } from "~/lib/web/http";
import { withdrawConsent } from "~/lib/server/groups";

/** A learner stops sharing individual progress with the organisation that arranged their place. */
export const POST: APIRoute = async (ctx) => {
  const u = apiUser(ctx);
  if (u instanceof Response) return u;
  const b = await readBody(ctx.request).catch(() => ({} as Record<string, any>));
  const ok = await withdrawConsent(u.id, String(b.seat ?? ""));
  if ((ctx.request.headers.get("accept") ?? "").includes("application/json")) return json({ ok }, ok ? 200 : 404);
  flash(ctx, ok ? "You no longer share your individual progress. The organisation continues to see anonymous totals only." : "Nothing to change.", ok ? "ok" : "info");
  return ctx.redirect("/partner", 303);
};
