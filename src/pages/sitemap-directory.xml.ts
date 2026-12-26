import type { APIRoute } from "astro";
import { all } from "~/lib/server/db";
import { profileIndexable, toPublic, type ProfileRow } from "~/lib/server/directory";
import { getSettings } from "~/lib/server/settings";

/**
 * XML sitemap for the directory: /directory and each listed profile that may be indexed
 * (ALA Certified or Active ALA Certified, with substantial content; see profileIndexable). Registered
 * and thin profiles, hidden or unlisted profiles and suspended accounts are never listed.
 */
export const GET: APIRoute = async ({ site }) => {
  const base = site?.toString().replace(/\/$/, "") ?? "";
  const settings = await getSettings();
  const rows = await all<ProfileRow>(
    `SELECT p.* FROM profiles p JOIN users u ON u.id = p.user_id
      WHERE p.listed = 1 AND p.hidden_by_admin = 0 AND p.tier != 'free' AND u.status = 'active'
      ORDER BY p.updated_at DESC LIMIT 45000`);
  const day = (t: number) => new Date(t).toISOString().slice(0, 10);
  const live = rows.filter((r) => profileIndexable(toPublic(r, settings)));
  const urls = [
    `  <url><loc>${base}/directory</loc></url>`,
    ...live.map((r) => `  <url><loc>${base}/directory/${encodeURIComponent(r.slug)}</loc>${r.updated_at ? `<lastmod>${day(r.updated_at)}</lastmod>` : ""}</url>`),
  ];
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;
  return new Response(xml, { headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=3600" } });
};
