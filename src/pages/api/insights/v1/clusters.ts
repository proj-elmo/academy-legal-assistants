import type { APIRoute } from "astro";
import { all } from "~/lib/server/db";
import { handle, ok } from "~/lib/server/insights-api";
import { parse } from "~/lib/server/insights";

/** GET (read): topic clusters with entities, questions and cornerstone. */
export const GET: APIRoute = (ctx) => handle(ctx, "read", async () => {
  const rows = await all<Record<string, any>>("SELECT c.*, (SELECT COUNT(*) FROM seo_pages p WHERE p.cluster_id = c.id) AS pages FROM seo_clusters c ORDER BY sort, name");
  return ok(rows.map((r) => ({ ...r, entities: parse(r.entities_json, []), questions: parse(r.questions_json, []) })), { total: rows.length });
});
