import { run, first } from "./db";
import { londonDay } from "./time";

/**
 * First-party analytics stored in D1 (no third-party trackers).
 * Without analytics consent, visitors are counted with a salted hash of IP + user agent
 * that rotates daily and is never stored in raw form; no cookie is set. With consent, a
 * random first-party visitor id cookie improves multi-day funnel attribution.
 */
export async function track(name: string, opts: { path?: string; userId?: string | null; visitor?: string; referrer?: string | null; props?: unknown } = {}) {
  try {
    const t = Date.now();
    await run(
      "INSERT INTO analytics_events (ts, day, name, path, visitor, user_id, referrer, props_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      t, londonDay(t), name, opts.path ?? null, opts.visitor ?? null, opts.userId ?? null,
      opts.referrer ? opts.referrer.slice(0, 200) : null, opts.props === undefined ? null : JSON.stringify(opts.props),
    );
  } catch {
    /* analytics must never break a request */
  }
}

/**
 * Automated traffic that passes the header checks below (headless browsers, site crawlers and
 * audit tools) loads pages far faster than a person can read them. A visitor who loads more than
 * BURST_PAGES_PER_MINUTE pages within one clock minute has all of that day's page views relabelled
 * as AUTOMATED_PAGEVIEW: they drop out of every report but are kept, not deleted.
 */
export const AUTOMATED_PAGEVIEW = "pageview_automated";
export const BURST_PAGES_PER_MINUTE = 12;

export async function reclassifyAutomatedPageviews(fromDay: string, toDay: string): Promise<number> {
  try {
    const r = await run(
      `UPDATE analytics_events SET name = '${AUTOMATED_PAGEVIEW}'
       WHERE name = 'pageview' AND day BETWEEN ? AND ? AND visitor IS NOT NULL
         AND (visitor || '|' || day) IN (
           SELECT visitor || '|' || day FROM analytics_events
           WHERE name IN ('pageview', '${AUTOMATED_PAGEVIEW}') AND day BETWEEN ? AND ? AND visitor IS NOT NULL
           GROUP BY visitor, day, ts / 60000 HAVING COUNT(*) > ?)`,
      fromDay, toDay, fromDay, toDay, BURST_PAGES_PER_MINUTE,
    );
    return r.meta.changes ?? 0;
  } catch {
    return 0;
  }
}

export async function automatedPageviewCount(fromDay: string, toDay: string): Promise<number> {
  return (await first<{ n: number }>(`SELECT COUNT(*) AS n FROM analytics_events WHERE name = '${AUTOMATED_PAGEVIEW}' AND day BETWEEN ? AND ?`, fromDay, toDay))?.n ?? 0;
}

export const BOT_UA = /bot|crawl|spider|slurp|preview|headless|lighthouse|monitor|curl|wget|python|httpclient|node|undici|axios|go-http|okhttp|java\/|scrapy|libwww|httpx|aiohttp|postman|insomnia|facebookexternalhit|whatsapp|telegram|slack|discord|embedly|zgrab|masscan|nmap|nuclei|censys|expanse|scan|check|uptime|fetch|feed|validator/i;

/**
 * Whether a page request looks like a person in a browser, for visitor analytics. Scanners and
 * scripts rarely send what every real browser sends on a page load: a Mozilla-style user agent,
 * an Accept-Language header and an Accept header that asks for HTML. Speculative prefetches
 * are skipped so one visit is not counted twice.
 */
export function looksLikeBrowserPageview(headers: Headers): boolean {
  const ua = headers.get("user-agent") ?? "";
  if (!ua.startsWith("Mozilla/") || BOT_UA.test(ua)) return false;
  if (!headers.get("accept-language")) return false;
  if (!(headers.get("accept") ?? "").includes("text/html")) return false;
  const purpose = (headers.get("sec-purpose") ?? headers.get("purpose") ?? "").toLowerCase();
  if (purpose.includes("prefetch") || purpose.includes("prerender")) return false;
  return true;
}
