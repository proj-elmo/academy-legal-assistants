import type { APIRoute } from "astro";
import { apiAdmin, readBody } from "~/lib/web/http";
import { backTo, Invalid, asList, intIn, str } from "~/lib/server/admin";
import { createAgentToken, revokeAgentToken } from "~/lib/server/agent-auth";

/**
 * Agent credentials. The plaintext token is shown exactly once, through a short-lived httpOnly
 * cookie read (and deleted) by the agents page; only its hash is stored.
 */
export const POST: APIRoute = async (ctx) => {
  const me = apiAdmin(ctx);
  if (me instanceof Response) return me;
  const b = await readBody(ctx.request);
  b._back = "/admin/insights/agents";
  try {
    if (b.action === "create") {
      const days = b.expires === "" || b.expires === "never" ? null : intIn(b.expires, "Expiry", 1, 365);
      const r = await createAgentToken(str(b.name, "Name", 80, true), asList(b.scopes), me.id, days);
      ctx.cookies.set("ala_agent_token", JSON.stringify({ id: r.id, token: r.token }), { path: "/admin/insights/agents", maxAge: 120, httpOnly: true, sameSite: "strict", secure: new URL(ctx.request.url).protocol === "https:" });
      return backTo(ctx, b, "Token created. Copy it now: it will not be shown again.");
    }
    if (b.action === "revoke") {
      await revokeAgentToken(str(b.id, "Token", 60, true), me.id);
      return backTo(ctx, b, "Token revoked.");
    }
    throw new Invalid("Unknown action.");
  } catch (e) {
    return backTo(ctx, b, e instanceof Error ? e.message : "Failed.", "bad");
  }
};
