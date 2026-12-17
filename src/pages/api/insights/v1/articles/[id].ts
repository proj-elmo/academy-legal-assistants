import type { APIRoute } from "astro";
import { articleInputFrom, articleOr404, auditWrite, fail, handle, ok } from "~/lib/server/insights-api";
import { first } from "~/lib/server/db";
import { LIVE_STATUSES, parse, revisions, saveArticle, tagsFor } from "~/lib/server/insights";
import { syncArticleRegistry } from "~/lib/server/seo-registry";

/** GET (read): one article (by id or slug) with its registry record, tags and revisions. */
export const GET: APIRoute = (ctx) => handle(ctx, "read", async () => {
  const a = await articleOr404(ctx.params.id!);
  const page = await first("SELECT * FROM seo_pages WHERE id = ?", `article:${a.id}`);
  const brief = await first<{ id: string; status: string; brief_json: string }>("SELECT id, status, brief_json FROM ins_briefs WHERE article_id = ? ORDER BY updated_at DESC LIMIT 1", a.id);
  const { preview_token: _p, ...rest } = a;
  return ok({ ...rest, tags: (await tagsFor(a.id)).map((t) => t.id), registry: page, brief: brief ? { id: brief.id, status: brief.status, brief: parse(brief.brief_json, {}) } : null, revisions: (await revisions(a.id)).slice(0, 20) });
});

/** PATCH (draft): update a draft. Live/approved/scheduled articles change only through amendments (links scope) unless an administrator. */
export const PATCH: APIRoute = (ctx) => handle(ctx, "draft", async (actor, b) => {
  const a = await articleOr404(ctx.params.id!);
  if (!actor.isAdmin && (LIVE_STATUSES.includes(a.status) || ["approved", "scheduled", "archived"].includes(a.status)))
    return fail(`This article is ${a.status}. Propose an amendment instead (POST /api/insights/v1/links/amendments).`, 409);
  const warnings: string[] = [];
  const input = await articleInputFrom(b, warnings);
  const saved = await saveArticle(a.id, input, actor.ref);
  const reg = await syncArticleRegistry(a.id, b, actor.ref);
  await auditWrite(actor, "insights.api_draft_updated", a.id, { slug: saved.slug, revision: saved.revision, fields: Object.keys(input) }, ctx.request);
  return ok({ id: saved.id, slug: saved.slug, status: saved.status, revision: saved.revision, warnings, registrySkipped: reg.skipped });
});
export const PUT = PATCH;
