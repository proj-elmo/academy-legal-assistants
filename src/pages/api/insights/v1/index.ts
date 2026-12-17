import type { APIRoute } from "astro";
import { requireActor } from "~/lib/server/agent-auth";
import { ok } from "~/lib/server/insights-api";

/** GET (read): who am I, my scopes, and the endpoint index. See docs/INSIGHTS_API.md. */
export const GET: APIRoute = async (ctx) => {
  const a = await requireActor(ctx, "read");
  if (a instanceof Response) return a;
  return ok({ actor: { ref: a.ref, name: a.name, admin: a.isAdmin, scopes: [...a.scopes] }, version: 1, docs: "docs/INSIGHTS_API.md" });
};
