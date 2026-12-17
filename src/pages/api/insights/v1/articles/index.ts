import type { APIRoute } from "astro";
import { all, first } from "~/lib/server/db";
import { articleInputFrom, auditWrite, fail, handle, ok, paging } from "~/lib/server/insights-api";
import { saveArticle } from "~/lib/server/insights";
import { syncArticleRegistry } from "~/lib/server/seo-registry";

/** GET (read): articles (no bodies). Filters: ?status=&category=&q= */
export const GET: APIRoute = (ctx) => handle(ctx, "read", async () => {
  const sp = ctx.url.searchParams;
  const { limit, offset } = paging(ctx.url);
  const where: string[] = [];
  const params: unknown[] = [];
  if (sp.get("status")) { where.push("a.status = ?"); params.push(sp.get("status")); }
  if (sp.get("category")) { where.push("a.category_id = ?"); params.push(sp.get("category")); }
  if (sp.get("q")) { where.push("(lower(a.title) LIKE ? OR a.slug LIKE ?)"); const l = `%${sp.get("q")!.toLowerCase()}%`; params.push(l, l); }
  const w = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const total = (await first<{ n: number }>(`SELECT COUNT(*) AS n FROM ins_articles a ${w}`, ...params))?.n ?? 0;
  const rows = await all(
    `SELECT a.id, a.slug, a.title, a.dek, a.format, a.category_id, a.series_id, a.status, a.word_count, a.reading_minutes, a.published_at, a.substantive_update_at, a.next_review_at, a.revision, a.updated_at,
            p.cluster_id, p.primary_query, p.primary_intent, p.is_cornerstone, p.cornerstone_page_id
     FROM ins_articles a LEFT JOIN seo_pages p ON p.id = 'article:' || a.id ${w} ORDER BY a.updated_at DESC LIMIT ? OFFSET ?`, ...params, limit, offset);
  return ok(rows, { total, limit, offset });
});

/** POST (draft): create a draft. Body uses the article file field names (camelCase) plus `body`. Never publishes. */
export const POST: APIRoute = (ctx) => handle(ctx, "draft", async (actor, b) => {
  if (!b.title) return fail("title is required");
  const warnings: string[] = [];
  const input = await articleInputFrom({ ...b, status: b.status ?? "draft" }, warnings);
  const a = await saveArticle(null, input, actor.ref);
  const reg = await syncArticleRegistry(a.id, b, actor.ref);
  await auditWrite(actor, "insights.api_draft_created", a.id, { slug: a.slug }, ctx.request);
  return ok({ id: a.id, slug: a.slug, status: a.status, revision: a.revision, warnings, registrySkipped: reg.skipped }, undefined, 201);
});
