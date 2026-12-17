import type { APIRoute } from "astro";
import { all } from "~/lib/server/db";

/**
 * XML sitemap for ALA Insights: /insights and every published, indexable article at its canonical
 * URL, with the last substantive update as lastmod. Drafts, previews, archived and noindex
 * articles, and filter/search URLs are never listed.
 */
export const GET: APIRoute = async ({ site }) => {
  const base = site?.toString().replace(/\/$/, "") ?? "";
  const rows = await all<{ slug: string; published_at: number; substantive_update_at: number | null }>(
    "SELECT slug, published_at, substantive_update_at FROM ins_articles WHERE status IN ('published','update-required') AND noindex = 0 AND published_at IS NOT NULL ORDER BY published_at DESC");
  const day = (t: number) => new Date(t).toISOString().slice(0, 10);
  const latest = rows.reduce((m, r) => Math.max(m, r.substantive_update_at ?? 0, r.published_at), 0);
  const urls = [
    `  <url><loc>${base}/insights</loc>${latest ? `<lastmod>${day(latest)}</lastmod>` : ""}</url>`,
    `  <url><loc>${base}/insights/briefing</loc></url>`,
    ...rows.map((r) => `  <url><loc>${base}/insights/${r.slug}</loc><lastmod>${day(Math.max(r.substantive_update_at ?? 0, r.published_at))}</lastmod></url>`),
  ];
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;
  return new Response(xml, { headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=3600" } });
};
