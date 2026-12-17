import type { APIRoute } from "astro";
import { all } from "~/lib/server/db";
import { articleOr404, handle, ok } from "~/lib/server/insights-api";
import { linkCounts } from "~/lib/server/seo-links";

/** GET (links): an article's outbound and inbound links, recommendations (both directions) and amendments. */
export const GET: APIRoute = (ctx) => handle(ctx, "links", async () => {
  const a = await articleOr404(ctx.params.id!);
  const pid = `article:${a.id}`;
  const [outbound, inbound, recsOut, recsIn, amendments, counts] = await Promise.all([
    all("SELECT dest_url, dest_page_id, anchor, location, link_type, dest_status FROM seo_links WHERE source_page_id = ? ORDER BY id", pid),
    all("SELECT source_url, source_page_id, anchor, location, link_type FROM seo_links WHERE dest_page_id = ? AND source_page_id != ? ORDER BY id", pid, pid),
    all("SELECT r.*, p.url AS dest_url, p.title AS dest_title FROM seo_link_recs r LEFT JOIN seo_pages p ON p.id = r.dest_page_id WHERE r.source_page_id = ? AND r.status IN ('proposed','accepted') ORDER BY r.score DESC", pid),
    all("SELECT r.*, p.url AS source_url, p.title AS source_title FROM seo_link_recs r LEFT JOIN seo_pages p ON p.id = r.source_page_id WHERE r.dest_page_id = ? AND r.status IN ('proposed','accepted') ORDER BY r.score DESC", pid),
    all("SELECT * FROM ins_amendments WHERE article_id = ? OR rec_id IN (SELECT id FROM seo_link_recs WHERE dest_page_id = ?) ORDER BY created_at DESC LIMIT 50", a.id, pid),
    linkCounts(pid),
  ]);
  return ok({ id: a.id, slug: a.slug, counts, outbound, inbound, recommendations: { outbound: recsOut, inbound: recsIn }, amendments });
});
