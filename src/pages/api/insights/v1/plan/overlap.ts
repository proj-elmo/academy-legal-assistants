import type { APIRoute } from "astro";
import { fail, handle, ok } from "~/lib/server/insights-api";
import { overlapReport, overallRecommendation } from "~/lib/server/seo-overlap";

/**
 * POST (plan): { title, query, relatedQueries?, intent?, cluster?, body?, excludePageId? }
 * Deterministic overlap check against every registry page. Results are *potential* conflicts.
 */
export const POST: APIRoute = (ctx) => handle(ctx, "plan", async (_actor, b) => {
  const title = String(b.title ?? b.topic ?? "").slice(0, 200);
  if (!title && !b.query) return fail("title (or topic) or query is required");
  const hits = await overlapReport({
    pageId: b.excludePageId ?? null, title: title || String(b.query), primaryQuery: b.query ?? null, relatedQueries: Array.isArray(b.relatedQueries) ? b.relatedQueries.slice(0, 20) : [],
    intent: b.intent ?? null, clusterId: b.cluster ?? null, body: typeof b.body === "string" ? b.body.slice(0, 100_000) : null,
  }, Math.min(20, Number(b.limit ?? 8) || 8));
  return ok({ overall: overallRecommendation(hits), hits, note: "Potential semantic or search-intent overlap only; not evidence of ranking cannibalisation." });
});
