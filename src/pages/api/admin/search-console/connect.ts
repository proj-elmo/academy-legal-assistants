import type { APIRoute } from "astro";
import { randomToken } from "~/lib/server/crypto";
import { authUrl } from "~/lib/server/search-console";
import { flash } from "~/lib/web/http";

/** Connect with Google: sends the admin to Google's consent screen (read-only Search Console access). */
export const GET: APIRoute = async (ctx) => {
  if (ctx.locals.user?.role !== "admin") return new Response("Not found", { status: 404 });
  const state = randomToken(24);
  const url = authUrl(ctx.url.origin, state);
  if (!url) {
    flash(ctx, "Add the GSC_OAUTH_CLIENT_ID and GSC_OAUTH_CLIENT_SECRET secrets first (see the set-up steps).", "bad");
    return ctx.redirect("/admin/search", 303);
  }
  ctx.cookies.set("ala_gsc_state", state, { path: "/api/admin/search-console", maxAge: 600, httpOnly: true, sameSite: "lax", secure: ctx.url.protocol === "https:" });
  return ctx.redirect(url, 302);
};
