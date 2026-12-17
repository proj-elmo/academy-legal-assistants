import type { APIRoute } from "astro";
import { handle, ok } from "~/lib/server/insights-api";
import { linkPlan } from "~/lib/server/seo-links";

/**
 * GET (links): pre-publication link plan for every article in the pipeline (read only).
 * Projected inbound counts, writer-suggested inbound links from briefs and their state, and the
 * engine's best extra inbound sources. `?sources=` (1–10) sets how many engine sources per article.
 */
export const GET: APIRoute = (ctx) => handle(ctx, "links", async () => {
  const n = Math.min(10, Math.max(1, Number(ctx.url.searchParams.get("sources")) || 3));
  const plan = await linkPlan({ engineSources: n });
  return ok(plan.articles, plan.summary);
});
