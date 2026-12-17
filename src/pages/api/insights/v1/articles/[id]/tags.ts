import type { APIRoute } from "astro";
import { articleInputFrom, articleOr404, auditWrite, fail, handle, ok } from "~/lib/server/insights-api";
import { LIVE_STATUSES, saveArticle } from "~/lib/server/insights";

/** PUT (draft): { tags: [ids] } — replace an article's tags (merged tags resolve to their target). */
export const PUT: APIRoute = (ctx) => handle(ctx, "draft", async (actor, b) => {
  const a = await articleOr404(ctx.params.id!);
  if (!Array.isArray(b.tags)) return fail("tags must be an array of tag ids");
  if (!actor.isAdmin && LIVE_STATUSES.includes(a.status)) return fail("Tags of a live article are changed by an editor.", 409);
  const warnings: string[] = [];
  const input = await articleInputFrom({ tags: b.tags }, warnings);
  const saved = await saveArticle(a.id, { tags: input.tags, revision_note: "Tags updated" }, actor.ref);
  await auditWrite(actor, "insights.api_tags_set", a.id, { tags: input.tags }, ctx.request);
  return ok({ id: saved.id, tags: input.tags, warnings });
});
export const POST = PUT;
