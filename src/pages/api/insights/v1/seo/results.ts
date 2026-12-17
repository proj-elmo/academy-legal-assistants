import type { APIRoute } from "astro";
import { auditWrite, handle, ok } from "~/lib/server/insights-api";
import { applyResults, pruneOpenConflicts } from "~/lib/server/seo-snapshot";

/** POST (seo): { prune: "seo_conflicts", keepIds } after a complete scan, or { table: seo_findings|seo_conflicts|seo_link_recs, rows: [...] } — upload offline analysis results. */
export const POST: APIRoute = (ctx) => handle(ctx, "seo", async (actor, b) => {
  if (b.prune === "seo_conflicts" && Array.isArray(b.keepIds)) return ok({ removed: await pruneOpenConflicts(b.keepIds.map(String)) });
  const written = await applyResults(String(b.table ?? ""), Array.isArray(b.rows) ? b.rows : []);
  if (b.final) await auditWrite(actor, "seo.offline_analysis_uploaded", null, { table: b.table, summary: b.summary ?? null }, ctx.request);
  return ok({ written });
});
