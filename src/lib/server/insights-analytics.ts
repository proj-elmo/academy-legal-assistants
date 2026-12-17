/**
 * Editorial analytics and conversion attribution for ALA Insights, built only on the Academy's
 * first-party `analytics_events` table (no third-party analytics).
 *
 * Roll-up: `rollupDay(day)` aggregates the reader events emitted by /api/insights/event
 * (ins_view {articleId, landing, organic}, ins_engaged {seconds}, ins_read_50, ins_read_90,
 * ins_link_click, ins_exercise_start, ins_exercise_complete) and newsletter_subscribe events whose
 * props name a source article, into `ins_daily` (one row per article per London day).
 *
 * Attribution model (documented in docs/INSIGHTS.md and shown in the dashboard):
 *  - Conversions: free_lesson_start, register, purchase (revenue = the purchase's order value).
 *  - Identity: the conversion's visitor id and/or user id. A user's visitor ids are the ids seen on
 *    their signed-in pageviews. Visitor ids are a first-party cookie only with analytics consent;
 *    without consent they are a daily-rotating hash, so journeys longer than a day are not linked.
 *  - Landings: a pageview with an external referrer, or the first pageview of a visitor on a day.
 *  - First touch: the earliest landing in the 30 days before the conversion. Last touch: the latest
 *    landing before the conversion. Credited to an article when that landing was /insights/<slug>.
 *  - Limits: cookie/visitor based, consent dependent, no cross-device linking, bots filtered by
 *    user agent only at collection time, capped at ATTRIBUTION_CAP conversions per query.
 */
import { all, batch, first } from "./db";
import { addDaysToDay, DAY_MS, londonDay } from "./time";
import { parse } from "./insights";

export const INS_EVENTS = ["ins_view", "ins_engaged", "ins_read_50", "ins_read_90", "ins_link_click", "ins_exercise_start", "ins_exercise_complete"] as const;
export const ATTRIBUTION_WINDOW_DAYS = 30;
export const ATTRIBUTION_CAP = 400;

/** Aggregate one London day of reader events into ins_daily (idempotent: rows are replaced). */
export async function rollupDay(day: string) {
  const rows = await all<{ a: string | null; name: string; n: number; v: number; landing: number | null; organic: number | null; secs: number | null }>(
    `SELECT json_extract(props_json, '$.articleId') AS a, name, COUNT(*) AS n, COUNT(DISTINCT visitor) AS v,
            SUM(CASE WHEN json_extract(props_json, '$.landing') IN (1, 'true') THEN 1 ELSE 0 END) AS landing,
            SUM(CASE WHEN json_extract(props_json, '$.organic') IN (1, 'true') THEN 1 ELSE 0 END) AS organic,
            SUM(MIN(MAX(COALESCE(CAST(json_extract(props_json, '$.seconds') AS INTEGER), 0), 0), 1800)) AS secs
     FROM analytics_events WHERE day = ? AND name IN (${INS_EVENTS.map(() => "?").join(",")}) GROUP BY a, name`, day, ...INS_EVENTS);
  // Newsletter sign-ups attributed to an article: props.articleId, or props.source = "article:<slug>".
  const subs = await all<{ a: string | null; src: string | null; n: number }>(
    `SELECT json_extract(props_json, '$.articleId') AS a, json_extract(props_json, '$.source') AS src, COUNT(*) AS n
     FROM analytics_events WHERE day = ? AND name = 'newsletter_subscribe' GROUP BY a, src`, day);
  const agg = new Map<string, Record<string, number>>();
  const g = (id: string) => { let x = agg.get(id); if (!x) agg.set(id, (x = {})); return x; };
  for (const r of rows) {
    if (!r.a || typeof r.a !== "string") continue;
    const x = g(r.a);
    switch (r.name) {
      case "ins_view": x.views = r.n; x.visitors = r.v; x.landings = r.landing ?? 0; x.organic = r.organic ?? 0; break;
      case "ins_engaged": x.engaged_seconds = r.secs ?? 0; break;
      case "ins_read_50": x.read_50 = r.v || r.n; break;
      case "ins_read_90": x.read_90 = r.v || r.n; break;
      case "ins_link_click": x.link_clicks = r.n; break;
      case "ins_exercise_start": x.exercise_starts = r.n; break;
      case "ins_exercise_complete": x.exercise_completions = r.n; break;
    }
  }
  for (const s of subs) {
    let id = typeof s.a === "string" ? s.a : null;
    if (!id && typeof s.src === "string" && s.src.startsWith("article:")) {
      const ref = s.src.slice(8);
      id = (await first<{ id: string }>("SELECT id FROM ins_articles WHERE slug = ? OR id = ?", ref, ref))?.id ?? null;
    }
    if (id) g(id).newsletter_signups = (g(id).newsletter_signups ?? 0) + s.n;
  }
  const known = new Set((await all<{ id: string }>("SELECT id FROM ins_articles")).map((r) => r.id));
  const stmts: [string, ...unknown[]][] = [["DELETE FROM ins_daily WHERE day = ?", day]];
  for (const [id, x] of agg) {
    if (!known.has(id)) continue;
    stmts.push([
      `INSERT INTO ins_daily (day, article_id, views, visitors, organic, landings, engaged_seconds, read_50, read_90, link_clicks, exercise_starts, exercise_completions, newsletter_signups)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      day, id, x.views ?? 0, x.visitors ?? 0, x.organic ?? 0, x.landings ?? 0, x.engaged_seconds ?? 0, x.read_50 ?? 0, x.read_90 ?? 0, x.link_clicks ?? 0,
      x.exercise_starts ?? 0, x.exercise_completions ?? 0, x.newsletter_signups ?? 0,
    ]);
  }
  for (let i = 0; i < stmts.length; i += 50) await batch(stmts.slice(i, i + 50));
  return { day, articles: stmts.length - 1 };
}

export interface ArticleStat {
  articleId: string; slug: string; title: string; status: string; clusterId: string | null; views: number; visitors: number; organic: number; landings: number;
  engagedSeconds: number; avgEngaged: number; read50: number; read90: number; linkClicks: number; exerciseStarts: number; exerciseCompletions: number; signups: number;
}

/** Per-article totals over a day range (from the daily roll-up). `visitors` sums daily uniques. */
export async function articleStats(fromDay: string, toDay: string): Promise<ArticleStat[]> {
  const rows = await all<{ article_id: string; slug: string; title: string; status: string; cluster_id: string | null; views: number; visitors: number; organic: number; landings: number; engaged: number; r50: number; r90: number; clicks: number; xs: number; xc: number; subs: number }>(
    `SELECT a.id AS article_id, a.slug, a.title, a.status, p.cluster_id,
       COALESCE(SUM(d.views),0) AS views, COALESCE(SUM(d.visitors),0) AS visitors, COALESCE(SUM(d.organic),0) AS organic, COALESCE(SUM(d.landings),0) AS landings,
       COALESCE(SUM(d.engaged_seconds),0) AS engaged, COALESCE(SUM(d.read_50),0) AS r50, COALESCE(SUM(d.read_90),0) AS r90, COALESCE(SUM(d.link_clicks),0) AS clicks,
       COALESCE(SUM(d.exercise_starts),0) AS xs, COALESCE(SUM(d.exercise_completions),0) AS xc, COALESCE(SUM(d.newsletter_signups),0) AS subs
     FROM ins_articles a LEFT JOIN ins_daily d ON d.article_id = a.id AND d.day >= ? AND d.day <= ? LEFT JOIN seo_pages p ON p.id = 'article:' || a.id
     WHERE a.status IN ('published','update-required') OR d.views > 0
     GROUP BY a.id ORDER BY views DESC, a.published_at DESC LIMIT 500`, fromDay, toDay);
  return rows.map((r) => ({
    articleId: r.article_id, slug: r.slug, title: r.title, status: r.status, clusterId: r.cluster_id, views: r.views, visitors: r.visitors, organic: r.organic, landings: r.landings,
    engagedSeconds: r.engaged, avgEngaged: r.views ? Math.round(r.engaged / r.views) : 0, read50: r.r50, read90: r.r90, linkClicks: r.clicks, exerciseStarts: r.xs,
    exerciseCompletions: r.xc, signups: r.subs,
  }));
}

export function clusterStats(stats: ArticleStat[], clusterNames: Map<string, string>) {
  const m = new Map<string, { clusterId: string; name: string; articles: number; views: number; organic: number; engagedSeconds: number; read90: number; linkClicks: number; signups: number }>();
  for (const s of stats) {
    const id = s.clusterId ?? "(none)";
    const x = m.get(id) ?? { clusterId: id, name: clusterNames.get(id) ?? "No cluster", articles: 0, views: 0, organic: 0, engagedSeconds: 0, read90: 0, linkClicks: 0, signups: 0 };
    x.articles++; x.views += s.views; x.organic += s.organic; x.engagedSeconds += s.engagedSeconds; x.read90 += s.read90; x.linkClicks += s.linkClicks; x.signups += s.signups;
    m.set(id, x);
  }
  return [...m.values()].sort((a, b) => b.views - a.views);
}

// ---------------------------------------------------------------------------------------------
// Attribution
// ---------------------------------------------------------------------------------------------

export interface AttributionRow { slug: string; firstTouch: Record<string, number>; lastTouch: Record<string, number>; firstRevenue: number; lastRevenue: number }
export interface AttributionResult {
  conversions: Record<string, number>; analysed: number; truncated: boolean; noIdentity: number;
  byArticle: AttributionRow[]; totals: { first: Record<string, number>; last: Record<string, number>; firstRevenue: number; lastRevenue: number };
}

const CONVERSIONS = ["free_lesson_start", "register", "purchase"] as const;

/** Pure: pick first/last landings from an ordered list of pageviews. Exported for tests. */
export function landingsOf(views: { ts: number; path: string | null; referrer: string | null; visitor: string | null }[]) {
  const seenDay = new Set<string>();
  const out: { ts: number; path: string }[] = [];
  for (const v of views) {
    const key = `${v.visitor ?? "-"}|${londonDay(v.ts)}`;
    const firstOfDay = !seenDay.has(key);
    seenDay.add(key);
    if ((v.referrer || firstOfDay) && v.path) out.push({ ts: v.ts, path: v.path });
  }
  return { first: out[0] ?? null, last: out[out.length - 1] ?? null };
}

const insightSlug = (path: string | null | undefined) => {
  const m = path ? /^\/insights\/([a-z0-9-]+)$/.exec(path) : null;
  return m ? m[1] : null;
};

export async function attribution(fromTs: number, toTs: number): Promise<AttributionResult> {
  const counts = await all<{ name: string; n: number }>(`SELECT name, COUNT(*) AS n FROM analytics_events WHERE ts >= ? AND ts < ? AND name IN (${CONVERSIONS.map(() => "?").join(",")}) GROUP BY name`, fromTs, toTs, ...CONVERSIONS);
  const conv = await all<{ ts: number; name: string; visitor: string | null; user_id: string | null; props_json: string | null }>(
    `SELECT ts, name, visitor, user_id, props_json FROM analytics_events WHERE ts >= ? AND ts < ? AND name IN (${CONVERSIONS.map(() => "?").join(",")}) ORDER BY ts DESC LIMIT ?`,
    fromTs, toTs, ...CONVERSIONS, ATTRIBUTION_CAP);
  const total = counts.reduce((a, b) => a + b.n, 0);
  const byArticle = new Map<string, AttributionRow>();
  const row = (slug: string) => { let r = byArticle.get(slug); if (!r) byArticle.set(slug, (r = { slug, firstTouch: {}, lastTouch: {}, firstRevenue: 0, lastRevenue: 0 })); return r; };
  const totals = { first: {} as Record<string, number>, last: {} as Record<string, number>, firstRevenue: 0, lastRevenue: 0 };
  const visitorCache = new Map<string, string[]>();
  let noIdentity = 0;
  for (const c of conv) {
    let visitors: string[] = c.visitor ? [c.visitor] : [];
    if (c.user_id) {
      let vs = visitorCache.get(c.user_id);
      if (!vs) {
        vs = (await all<{ visitor: string }>("SELECT DISTINCT visitor FROM analytics_events WHERE user_id = ? AND visitor IS NOT NULL AND name = 'pageview' AND ts >= ? LIMIT 20", c.user_id, c.ts - ATTRIBUTION_WINDOW_DAYS * DAY_MS)).map((r) => r.visitor);
        visitorCache.set(c.user_id, vs);
      }
      visitors = [...new Set([...visitors, ...vs])];
    }
    if (!visitors.length && !c.user_id) { noIdentity++; continue; }
    const where = [visitors.length ? `visitor IN (${visitors.map(() => "?").join(",")})` : "", c.user_id ? "user_id = ?" : ""].filter(Boolean).join(" OR ");
    const views = await all<{ ts: number; path: string | null; referrer: string | null; visitor: string | null }>(
      `SELECT ts, path, referrer, visitor FROM analytics_events WHERE name = 'pageview' AND ts >= ? AND ts <= ? AND (${where}) ORDER BY ts LIMIT 500`,
      c.ts - ATTRIBUTION_WINDOW_DAYS * DAY_MS, c.ts, ...visitors, ...(c.user_id ? [c.user_id] : []));
    const { first: ft, last: lt } = landingsOf(views);
    const revenue = c.name === "purchase" ? Number(parse<{ amount?: number }>(c.props_json, {}).amount ?? 0) || 0 : 0;
    const fs = insightSlug(ft?.path), ls = insightSlug(lt?.path);
    if (fs) { const r = row(fs); r.firstTouch[c.name] = (r.firstTouch[c.name] ?? 0) + 1; r.firstRevenue += revenue; totals.first[c.name] = (totals.first[c.name] ?? 0) + 1; totals.firstRevenue += revenue; }
    if (ls) { const r = row(ls); r.lastTouch[c.name] = (r.lastTouch[c.name] ?? 0) + 1; r.lastRevenue += revenue; totals.last[c.name] = (totals.last[c.name] ?? 0) + 1; totals.lastRevenue += revenue; }
  }
  return {
    conversions: Object.fromEntries(counts.map((c) => [c.name, c.n])), analysed: conv.length, truncated: total > conv.length, noIdentity,
    byArticle: [...byArticle.values()].sort((a, b) => (b.lastRevenue + b.firstRevenue) - (a.lastRevenue + a.firstRevenue) || Object.values(b.lastTouch).reduce((x, y) => x + y, 0) - Object.values(a.lastTouch).reduce((x, y) => x + y, 0)),
    totals,
  };
}

/** Day-range helper: last `days` London days ending yesterday... or today when includeToday. */
export function dayRange(days: number, includeToday = true) {
  const to = includeToday ? londonDay() : addDaysToDay(londonDay(), -1);
  return { from: addDaysToDay(to, -(Math.max(1, days) - 1)), to };
}
