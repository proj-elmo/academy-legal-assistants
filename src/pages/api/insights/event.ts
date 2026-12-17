import type { APIRoute } from "astro";
import { sameOrigin } from "~/lib/web/http";
import { first } from "~/lib/server/db";
import { limitByIp } from "~/lib/server/security";
import { BOT_UA, track } from "~/lib/server/analytics";
import { internalPath } from "~/lib/server/insights-render";
import { siteOrigins } from "~/lib/server/insights";

/**
 * Reader analytics beacons from Insights article pages (first-party; written to analytics_events
 * via `track`). The daily roll-up into ins_daily is done by insightsDaily. Events emitted, all with
 * props.articleId:
 *
 *   ins_view               {articleId, landing: boolean, organic: boolean}
 *                          landing = first pageview of the browser session (sessionStorage);
 *                          organic = landing with a search-engine referrer (google, bing, duckduckgo, yahoo, ecosia, …)
 *   ins_engaged            {articleId, seconds}   visible, active reading time for one page view (capped at 1800)
 *   ins_read_50            {articleId}            reader reached 50% of the article body
 *   ins_read_90            {articleId}            reader reached 90% of the article body
 *   ins_link_click         {articleId, href, dest} href = clicked URL (internal path or external origin+path), dest = "internal" | "external"
 *   ins_exercise_start     {articleId, exerciseId}
 *   ins_exercise_complete  {articleId, exerciseId, score, max}   (recorded by /api/insights/exercise after server marking)
 *
 * The request is a POST of JSON (navigator.sendBeacon with a text/plain or JSON body). Bots are ignored.
 */
const NAMES = new Set(["view", "engaged", "read_50", "read_90", "link_click", "exercise_start"]);
const ok = () => new Response(null, { status: 204, headers: { "cache-control": "no-store" } });

export const POST: APIRoute = async ({ request, locals }) => {
  if (!sameOrigin(request)) return new Response(null, { status: 403 });
  const ua = request.headers.get("user-agent") ?? "";
  if (!ua || BOT_UA.test(ua)) return ok();
  if (!(await limitByIp(request, "ins-event", 240, 600))) return new Response(null, { status: 429 });
  const text = await request.text().catch(() => "");
  if (text.length > 4000) return new Response(null, { status: 413 });
  let b: Record<string, any> = {};
  try { b = JSON.parse(text || "{}"); } catch { return new Response(null, { status: 400 }); }
  const name = String(b.name ?? "");
  const articleId = String(b.articleId ?? "");
  if (!NAMES.has(name) || !/^[\w-]{3,64}$/.test(articleId)) return new Response(null, { status: 400 });
  const a = await first<{ slug: string }>("SELECT slug FROM ins_articles WHERE id = ? AND status IN ('published','update-required')", articleId);
  if (!a) return ok(); // previews and unknown articles are not counted
  const props: Record<string, unknown> = { articleId };
  switch (name) {
    case "view": props.landing = b.landing === true; props.organic = b.landing === true && b.organic === true; break;
    case "engaged": {
      const s = Math.floor(Number(b.seconds));
      if (!Number.isFinite(s) || s < 1) return ok();
      props.seconds = Math.min(1800, s);
      break;
    }
    case "link_click": {
      const href = String(b.href ?? "").slice(0, 400);
      const internal = internalPath(href, [new URL(request.url).origin, ...siteOrigins()]);
      if (internal) { props.href = internal; props.dest = "internal"; }
      else {
        try { const u = new URL(href); if (!/^https?:$/.test(u.protocol)) return ok(); props.href = (u.origin + u.pathname).slice(0, 200); props.dest = "external"; } catch { return ok(); }
      }
      break;
    }
    case "exercise_start": {
      const ex = String(b.exerciseId ?? "");
      if (!/^[\w-]{1,80}$/.test(ex)) return ok();
      props.exerciseId = ex;
      break;
    }
  }
  const ref = typeof b.referrer === "string" && name === "view" ? b.referrer.slice(0, 200) : null;
  await track(`ins_${name}`, { path: `/insights/${a.slug}`, userId: locals.user?.id ?? null, visitor: locals.visitor, referrer: ref, props });
  return ok();
};
