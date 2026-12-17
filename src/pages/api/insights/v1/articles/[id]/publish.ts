import type { APIRoute } from "astro";
import { articleOr404, auditWrite, fail, handle, ok } from "~/lib/server/insights-api";
import { publishArticle } from "~/lib/server/insights-checks";

/** POST (publish): { at?: ISO date } — publish or schedule through publishArticle, which enforces the checks and settings.insights.agentPublish. */
export const POST: APIRoute = (ctx) => handle(ctx, "publish", async (actor, b) => {
  const a = await articleOr404(ctx.params.id!);
  let at: number | null = null;
  if (b.at) { at = Date.parse(String(b.at)); if (!Number.isFinite(at)) return fail("at must be an ISO date-time"); }
  const r = await publishArticle(a.id, actor, { at });
  await auditWrite(actor, "insights.api_publish", a.id, { slug: a.slug, ...r }, ctx.request);
  return ok({ id: a.id, slug: a.slug, ...r });
});
