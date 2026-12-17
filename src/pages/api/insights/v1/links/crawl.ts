import type { APIRoute } from "astro";
import { all } from "~/lib/server/db";
import { auditWrite, fail, handle, ok } from "~/lib/server/insights-api";
import { destResolver, recordStaticLinks, type CapturedLink } from "~/lib/server/seo-links";

/** GET (seo): the static registry pages a crawler should fetch. */
export const GET: APIRoute = (ctx) => handle(ctx, "seo", async () => {
  const rows = await all<{ url: string }>("SELECT url FROM seo_pages WHERE source = 'static' AND status = 'live' ORDER BY url");
  return ok(rows.map((r) => r.url), { total: rows.length });
});

/**
 * POST (seo): { pages: [{ url, links: [{ href, text, location, noncanonical }] }], observed?: { "/path": httpStatus } }
 * Records links captured from rendered static pages (by `insights-cli.mjs crawl`).
 */
export const POST: APIRoute = (ctx) => handle(ctx, "seo", async (actor, b) => {
  if (!Array.isArray(b.pages)) return fail("pages must be an array");
  const observed: Record<string, number> = b.observed && typeof b.observed === "object" ? b.observed : {};
  const results: { url: string; recorded: number; skipped?: string }[] = [];
  const resolver = await destResolver();
  // Each page is one D1 batch; keep requests small enough for the free plan's per-request limits.
  for (const p of b.pages.slice(0, 20)) {
    if (!p || typeof p.url !== "string" || !Array.isArray(p.links)) continue;
    results.push({ url: p.url, ...(await recordStaticLinks(p.url, p.links as CapturedLink[], observed, resolver)) });
  }
  await auditWrite(actor, "seo.static_links_recorded", null, { pages: results.length, links: results.reduce((a, r) => a + r.recorded, 0) }, ctx.request);
  return ok(results);
});
