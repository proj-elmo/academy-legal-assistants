import type { APIRoute } from "astro";
import { all, first } from "~/lib/server/db";
import { handle, ok, paging } from "~/lib/server/insights-api";

/** GET (read): registry pages. Filters: ?source=static|article|planned&status=&cluster=&type=&q= */
export const GET: APIRoute = (ctx) => handle(ctx, "read", async () => {
  const sp = ctx.url.searchParams;
  const { limit, offset } = paging(ctx.url);
  const where: string[] = [];
  const params: unknown[] = [];
  for (const [k, col] of [["source", "source"], ["status", "status"], ["cluster", "cluster_id"], ["type", "page_type"]] as const) {
    const v = sp.get(k);
    if (v) { where.push(`${col} = ?`); params.push(v); }
  }
  const q = sp.get("q");
  if (q) { where.push("(lower(title) LIKE ? OR lower(url) LIKE ? OR lower(coalesce(primary_query,'')) LIKE ?)"); const l = `%${q.toLowerCase()}%`; params.push(l, l, l); }
  const w = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const total = (await first<{ n: number }>(`SELECT COUNT(*) AS n FROM seo_pages ${w}`, ...params))?.n ?? 0;
  const rows = await all(`SELECT * FROM seo_pages ${w} ORDER BY url LIMIT ? OFFSET ?`, ...params, limit, offset);
  return ok(rows, { total, limit, offset });
});
