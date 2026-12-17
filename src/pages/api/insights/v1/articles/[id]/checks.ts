import type { APIRoute } from "astro";
import { articleOr404, handle, ok } from "~/lib/server/insights-api";
import { runChecks } from "~/lib/server/insights-checks";

/** GET|POST (review): run the mandatory pre-publication checks (read-only). */
const run_: APIRoute = (ctx) => handle(ctx, "review", async () => {
  const a = await articleOr404(ctx.params.id!);
  const { results, blocking } = await runChecks(a.id);
  return ok({ id: a.id, slug: a.slug, status: a.status, blocking, results });
});
export const GET = run_;
export const POST = run_;
