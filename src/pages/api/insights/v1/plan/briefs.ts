import type { APIRoute } from "astro";
import { all, first, run } from "~/lib/server/db";
import { auditWrite, fail, handle, ok, paging } from "~/lib/server/insights-api";
import { newId } from "~/lib/server/crypto";
import { validSlug, parse } from "~/lib/server/insights";

/** GET (read): briefs, newest first (?id= for one). */
export const GET: APIRoute = (ctx) => handle(ctx, "read", async () => {
  const id = ctx.url.searchParams.get("id");
  if (id) {
    const b = await first<Record<string, any>>("SELECT * FROM ins_briefs WHERE id = ? OR proposed_slug = ? ORDER BY updated_at DESC LIMIT 1", id, id);
    if (!b) return fail("Brief not found", 404);
    return ok({ ...b, brief: parse(b.brief_json, {}) });
  }
  const { limit, offset } = paging(ctx.url);
  const total = (await first<{ n: number }>("SELECT COUNT(*) AS n FROM ins_briefs"))?.n ?? 0;
  return ok(await all("SELECT id, article_id, proposed_slug, status, created_by, created_at, updated_at FROM ins_briefs ORDER BY updated_at DESC LIMIT ? OFFSET ?", limit, offset), { total, limit, offset });
});

/** POST (plan): { slug, brief: InsightBrief, articleId? } — create a brief (status draft). */
export const POST: APIRoute = (ctx) => handle(ctx, "plan", async (actor, b) => {
  const slug = String(b.slug ?? b.brief?.slug ?? "");
  const err = validSlug(slug);
  if (err) return fail(err);
  if (!b.brief || typeof b.brief !== "object") return fail("brief (object) is required");
  const brief = b.brief as Record<string, unknown>;
  for (const k of ["title", "primaryIntent", "primaryTopic", "audience"]) if (!brief[k]) return fail(`brief.${k} is required`);
  const json = JSON.stringify(brief);
  if (json.length > 60_000) return fail("brief is too large");
  const id = newId("brf_");
  const t = Date.now();
  const articleId = b.articleId && (await first("SELECT 1 FROM ins_articles WHERE id = ?", String(b.articleId))) ? String(b.articleId) : null;
  await run("INSERT INTO ins_briefs (id, article_id, proposed_slug, brief_json, status, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, 'draft', ?, ?, ?)", id, articleId, slug, json, actor.ref, t, t);
  await auditWrite(actor, "insights.brief_created", id, { slug }, ctx.request);
  return ok({ id, slug, status: "draft" }, undefined, 201);
});
