import type { APIRoute } from "astro";
import { all, first } from "~/lib/server/db";
import { handle, ok, paging } from "~/lib/server/insights-api";
import { parse } from "~/lib/server/insights";

/** GET (seo): audit findings (?status=open&kind=&severity=). */
export const GET: APIRoute = (ctx) => handle(ctx, "seo", async () => {
  const sp = ctx.url.searchParams;
  const { limit, offset } = paging(ctx.url);
  const where = ["status = ?"];
  const params: unknown[] = [sp.get("status") ?? "open"];
  if (sp.get("kind")) { where.push("kind = ?"); params.push(sp.get("kind")); }
  if (sp.get("severity")) { where.push("severity = ?"); params.push(sp.get("severity")); }
  const total = (await first<{ n: number }>(`SELECT COUNT(*) AS n FROM seo_findings WHERE ${where.join(" AND ")}`, ...params))?.n ?? 0;
  const rows = await all<Record<string, any>>(`SELECT * FROM seo_findings WHERE ${where.join(" AND ")} ORDER BY CASE severity WHEN 'error' THEN 0 WHEN 'warning' THEN 1 ELSE 2 END, kind, id LIMIT ? OFFSET ?`, ...params, limit, offset);
  return ok(rows.map((r) => ({ ...r, detail: parse(r.detail_json, {}) })), { total, limit, offset });
});
