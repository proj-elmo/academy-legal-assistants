import type { APIRoute } from "astro";
import { all, first } from "~/lib/server/db";
import { auditWrite, fail, handle, ok, paging } from "~/lib/server/insights-api";
import { proposeAmendment } from "~/lib/server/seo-links";
import { getSettings } from "~/lib/server/settings";
import { applyAmendment } from "~/lib/server/seo-links";

/** GET (links): amendments (?status=proposed&article=). */
export const GET: APIRoute = (ctx) => handle(ctx, "links", async () => {
  const sp = ctx.url.searchParams;
  const { limit, offset } = paging(ctx.url);
  const where = ["m.status = ?"];
  const params: unknown[] = [sp.get("status") ?? "proposed"];
  if (sp.get("article")) { where.push("m.article_id = ?"); params.push(sp.get("article")); }
  const total = (await first<{ n: number }>(`SELECT COUNT(*) AS n FROM ins_amendments m WHERE ${where.join(" AND ")}`, ...params))?.n ?? 0;
  const rows = await all(`SELECT m.*, a.slug, a.title FROM ins_amendments m LEFT JOIN ins_articles a ON a.id = m.article_id WHERE ${where.join(" AND ")} ORDER BY m.created_at DESC LIMIT ? OFFSET ?`, ...params, limit, offset);
  return ok(rows, { total, limit, offset });
});

/**
 * POST (links): { articleId, find, replace, kind?: "link"|"text", recId?, reason? } — propose an amendment.
 * Minor link amendments are applied at once only when settings.insights.linkAmendments = "direct".
 */
export const POST: APIRoute = (ctx) => handle(ctx, "links", async (actor, b) => {
  if (!b.articleId || typeof b.find !== "string" || typeof b.replace !== "string") return fail("articleId, find and replace are required");
  const m = await proposeAmendment({ articleId: String(b.articleId), find: b.find, replace: b.replace, kind: b.kind === "text" ? "text" : "link", recId: b.recId ?? null, reason: b.reason ? String(b.reason).slice(0, 500) : null }, actor.ref);
  await auditWrite(actor, "insights.api_amendment_proposed", m.id, { article: m.article_id, kind: m.kind }, ctx.request);
  const s = await getSettings();
  if (m.kind === "link" && m.status === "proposed" && s.insights.linkAmendments === "direct") {
    await applyAmendment(m.id, actor.ref);
    return ok({ ...m, status: "applied" }, undefined, 201);
  }
  return ok(m, undefined, 201);
});
