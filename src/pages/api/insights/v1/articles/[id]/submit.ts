import type { APIRoute } from "astro";
import { articleOr404, auditWrite, fail, handle, ok } from "~/lib/server/insights-api";
import { saveArticle } from "~/lib/server/insights";
import { runChecks } from "~/lib/server/insights-checks";

/** POST (review): submit a draft for editorial review (status "review"). Returns the current check results. */
export const POST: APIRoute = (ctx) => handle(ctx, "review", async (actor, b) => {
  const a = await articleOr404(ctx.params.id!);
  if (!["idea", "planned", "draft", "fact-check", "review"].includes(a.status)) return fail(`An article that is ${a.status} cannot be submitted for review.`, 409);
  const saved = await saveArticle(a.id, { status: "review", revision_note: typeof b.note === "string" ? b.note.slice(0, 300) : "Submitted for review" }, actor.ref);
  const { results, blocking } = await runChecks(a.id);
  await auditWrite(actor, "insights.submitted_for_review", a.id, { slug: a.slug, blocking }, ctx.request);
  return ok({ id: saved.id, status: saved.status, blocking, failing: results.filter((r) => r.status === "fail").map((r) => r.id) });
});
