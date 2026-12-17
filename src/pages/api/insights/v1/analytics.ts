import type { APIRoute } from "astro";
import { all } from "~/lib/server/db";
import { handle, ok } from "~/lib/server/insights-api";
import { articleStats, attribution, clusterStats, dayRange } from "~/lib/server/insights-analytics";
import { DAY_MS } from "~/lib/server/time";

/** GET (analytics): ?days=30[&attribution=1] — per-article and per-cluster editorial analytics, optional attribution. */
export const GET: APIRoute = (ctx) => handle(ctx, "analytics", async () => {
  const days = Math.min(400, Math.max(1, Number(ctx.url.searchParams.get("days") ?? 30) || 30));
  const r = dayRange(days);
  const stats = await articleStats(r.from, r.to);
  const names = new Map((await all<{ id: string; name: string }>("SELECT id, name FROM seo_clusters")).map((c) => [c.id, c.name]));
  const attr = ctx.url.searchParams.get("attribution") === "1" ? await attribution(Date.now() - days * DAY_MS, Date.now()) : null;
  return ok({ range: r, articles: stats, clusters: clusterStats(stats, names), attribution: attr, limits: "First-party, consent-dependent visitor ids; no cross-device linking; bots filtered by user agent at collection; roll-up refreshed daily." });
});
