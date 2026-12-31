import type { APIRoute } from "astro";
import { isProduction, sendsRealEmail } from "~/lib/server/env";
import { storeDay } from "~/lib/server/search-console";

/** Test aid (never in production): fills the local Search Console warehouse with sample rows for the last N days. */
export const GET: APIRoute = async ({ locals, url }) => {
  if (isProduction() || sendsRealEmail()) return new Response("Not found", { status: 404 });
  if (locals.user?.role !== "admin") return new Response("Admins only", { status: 403 });
  const n = Math.min(120, Number(url.searchParams.get("days") ?? 40) || 40);
  const base = url.origin;
  for (let i = 3; i < n + 3; i++) {
    const date = new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10);
    const k = 1 + (i % 5);
    const row = (keys: string[], c: number, imp: number, p: number) => ({ keys, clicks: c, impressions: imp, ctr: imp ? c / imp : 0, position: p });
    await storeDay(date, {
      site: [row([], 12 * k, 400 * k, 18.4)],
      page: [row([`${base}/`], 6 * k, 150 * k, 12.1), row([`${base}/insights/sample-article`], 4 * k, 200 * k, 21.3)],
      query: [row(["legal assistant course", `${base}/`], 5 * k, 120 * k, 9.8), row(["sample legal assistant query", `${base}/insights/sample-article`], 3 * k, 90 * k, 24.2)],
      country: [row(["gbr"], 10 * k, 330 * k, 17.2), row(["irl"], 2 * k, 70 * k, 22.5)],
      device: [row(["MOBILE"], 7 * k, 260 * k, 19.1), row(["DESKTOP"], 5 * k, 140 * k, 17.0)],
    }, true);
  }
  return new Response(JSON.stringify({ ok: true, days: n }), { headers: { "content-type": "application/json" } });
};
