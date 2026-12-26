import type { APIRoute } from "astro";
import { SESSION_COOKIE, destroySession, revokeAllSessions } from "~/lib/server/auth";
import { audit } from "~/lib/server/security";
import { bad, flash, readBody, sameOrigin } from "~/lib/web/http";

/**
 * Sign out. Revokes this browser's session server-side. With `scope=all` (signed in), revokes every
 * session for the account ("sign out of all devices"), for example after using a shared computer.
 */
export const POST: APIRoute = async (ctx) => {
  if (!sameOrigin(ctx.request)) return bad("Cross-origin request refused", 403);
  let scope = "";
  try { scope = String((await readBody(ctx.request)).scope ?? ""); } catch { /* sign out this device */ }
  const u = ctx.locals.user;
  if (scope === "all" && u) {
    const n = await revokeAllSessions(u.id);
    await audit(u.id, "auth.signout_all", u.id, { sessions: n }, ctx.request);
    ctx.cookies.delete(SESSION_COOKIE, { path: "/" });
    flash(ctx, "You have been signed out on every device.", "info");
    return ctx.redirect("/login", 303);
  }
  await destroySession(ctx.cookies);
  return ctx.redirect("/", 303);
};
