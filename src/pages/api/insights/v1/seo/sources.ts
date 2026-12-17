import type { APIRoute } from "astro";
import { auditWrite, fail, handle, ok } from "~/lib/server/insights-api";
import { externalSources, recordSourceChecks } from "~/lib/server/seo-audit";

/** GET (seo): external source URLs cited by live articles (for `insights-cli.mjs sources`). */
export const GET: APIRoute = (ctx) => handle(ctx, "seo", async () => { const s = await externalSources(); return ok(s, { total: s.length }); });

/** POST (seo): { results: [{ articleId, url, status, ok }] } — record the CLI's HEAD/GET checks as broken-reference findings. */
export const POST: APIRoute = (ctx) => handle(ctx, "seo", async (actor, b) => {
  if (!Array.isArray(b.results)) return fail("results must be an array");
  const results = b.results.slice(0, 2000).filter((r: any) => r && typeof r.articleId === "string" && typeof r.url === "string").map((r: any) => ({ articleId: r.articleId, url: r.url.slice(0, 500), status: r.status, ok: !!r.ok }));
  const r = await recordSourceChecks(results);
  await auditWrite(actor, "seo.sources_checked", null, { checked: results.length, broken: results.filter((x: any) => !x.ok).length }, ctx.request);
  return ok(r);
});
