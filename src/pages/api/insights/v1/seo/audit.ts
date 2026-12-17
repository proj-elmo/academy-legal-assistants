import type { APIRoute } from "astro";
import { auditWrite, handle, ok } from "~/lib/server/insights-api";
import { runAudit, runConflictScan } from "~/lib/server/seo-audit";
import { computeRecommendations } from "~/lib/server/seo-links";

/** POST (seo): { conflicts?: true, recommendations?: true } — run the link audit now (and optionally the conflict scan / recommendations). */
export const POST: APIRoute = (ctx) => handle(ctx, "seo", async (actor, b) => {
  const recommendations = b.recommendations === false ? null : await computeRecommendations();
  const audit = await runAudit();
  const conflicts = b.conflicts === false ? null : await runConflictScan();
  await auditWrite(actor, "seo.audit_run", null, { audit: { opened: audit.opened, resolved: audit.resolved, current: audit.current } }, ctx.request);
  return ok({ audit, recommendations, conflicts });
});
