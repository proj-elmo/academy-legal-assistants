import type { APIRoute } from "astro";
import { all } from "~/lib/server/db";
import { listCategories } from "~/lib/server/insights";

/** RSS 2.0 feed of the 30 most recent published, indexable articles (standfirst summaries, not full text). */
const x = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]!).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");

export const GET: APIRoute = async ({ site }) => {
  const base = site?.toString().replace(/\/$/, "") ?? "";
  const rows = await all<{ slug: string; title: string; dek: string | null; seo_description: string | null; category_id: string | null; published_at: number; substantive_update_at: number | null }>(
    "SELECT slug, title, dek, seo_description, category_id, published_at, substantive_update_at FROM ins_articles WHERE status IN ('published','update-required') AND noindex = 0 AND published_at IS NOT NULL ORDER BY published_at DESC LIMIT 30");
  const cats = await listCategories();
  const latest = rows.reduce((m, r) => Math.max(m, r.substantive_update_at ?? 0, r.published_at), 0);
  const items = rows.map((r) => {
    const url = `${base}/insights/${r.slug}`;
    const cat = cats.find((c) => c.id === r.category_id)?.name;
    return `    <item>
      <title>${x(r.title)}</title>
      <link>${x(url)}</link>
      <guid isPermaLink="true">${x(url)}</guid>
      <pubDate>${new Date(r.published_at).toUTCString()}</pubDate>
      <description>${x(r.dek ?? r.seo_description ?? "")}</description>${cat ? `\n      <category>${x(cat)}</category>` : ""}
      <dc:creator>Academy of Legal Assistants</dc:creator>
    </item>`;
  }).join("\n");
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <channel>
    <title>ALA Insights</title>
    <link>${x(base)}/insights</link>
    <atom:link href="${x(base)}/insights/rss.xml" rel="self" type="application/rss+xml" />
    <description>Perspectives, practical knowledge and professional development for legal support professionals in England and Wales, from the Academy of Legal Assistants.</description>
    <language>en-gb</language>
    <copyright>© ${new Date().getFullYear()} Academy of Legal Assistants</copyright>
    ${latest ? `<lastBuildDate>${new Date(latest).toUTCString()}</lastBuildDate>` : ""}
${items}
  </channel>
</rss>
`;
  return new Response(xml, { headers: { "content-type": "application/rss+xml; charset=utf-8", "cache-control": "public, max-age=900" } });
};
