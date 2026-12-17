import type { APIRoute } from "astro";
import { all, first } from "~/lib/server/db";
import { handle, ok, paging, auditWrite, fail } from "~/lib/server/insights-api";
import { updateSeoPage, type SeoPageRow } from "~/lib/server/insights";

const FIELDS = ["title", "page_type", "primary_topic", "primary_intent", "primary_query", "related_queries_json", "secondary_intents_json", "audience", "entities_json", "cluster_id", "cornerstone_page_id", "is_cornerstone", "purpose", "products_json", "modules_json", "scope", "exclusions", "status", "indexable", "last_review_at"] as const;

/** GET (read): the intent ownership registry with its change history count. */
export const GET: APIRoute = (ctx) => handle(ctx, "read", async () => {
  const { limit, offset } = paging(ctx.url);
  const total = (await first<{ n: number }>("SELECT COUNT(*) AS n FROM seo_pages"))?.n ?? 0;
  const rows = await all(`SELECT p.*, (SELECT COUNT(*) FROM seo_changes c WHERE c.page_id = p.id) AS changes FROM seo_pages p ORDER BY p.cluster_id, p.is_cornerstone DESC, p.url LIMIT ? OFFSET ?`, limit, offset);
  return ok(rows, { total, limit, offset });
});

/** PATCH (seo): { id, ...fields } — update registry fields (JSON fields accept arrays). History recorded. */
export const PATCH: APIRoute = (ctx) => handle(ctx, "seo", async (actor, b) => {
  const id = String(b.id ?? "");
  if (!id) return fail("id is required");
  const patch: Record<string, unknown> = {};
  for (const k of FIELDS) {
    if (b[k] === undefined) continue;
    patch[k] = k.endsWith("_json") && Array.isArray(b[k]) ? JSON.stringify(b[k]) : b[k];
  }
  const row = await updateSeoPage(id, patch as Partial<SeoPageRow>, actor.ref);
  await auditWrite(actor, "seo.registry_updated", id, { fields: Object.keys(patch) }, ctx.request);
  return ok(row);
});
