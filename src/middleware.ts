import { defineMiddleware } from "astro:middleware";
import { getSessionUser } from "~/lib/server/auth";
import { BOT_UA, looksLikeBrowserPageview, track } from "~/lib/server/analytics";
import { getEnv, isPreview, isProduction, rememberOrigin } from "~/lib/server/env";
import { hmacHex, randomToken, timingSafeEqual } from "~/lib/server/crypto";
import { clientIp } from "~/lib/server/security";
import { londonDay } from "~/lib/server/time";
import { REF_COOKIE, recordReferral } from "~/lib/server/referrals";

const STATIC = /^\/(_astro|_image|fonts|brand|favicon|robots\.txt|sitemap|og\/)/;
// Never indexed (X-Robots-Tag on every response type, so PDFs, CSVs, images and JSON are covered too).
// A prefix ending in "/" matches below it only; otherwise the path itself and anything below it.
const PRIVATE_PREFIXES = [
  "/affiliate", "/partner", "/r/", "/group/", "/redeem", "/dashboard", "/learn", "/admin", "/account", "/assessment/", "/exam", "/simulations", "/revision", "/flashcards", "/daily", "/achievements", "/skills", "/leaderboard", "/profile/edit", "/inbox", "/checkout", "/membership/manage", "/revalidation", "/cpd", "/certificate/", "/first-day/results",
  "/api/", "/dev/", "/auth/", "/login", "/unsubscribe", "/verify/", "/badge/", "/media/", "/partner-assets/", "/insights/briefing/", "/insights/research/",
];
const SECURITY_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Frame-Options": "DENY",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(self)",
  "Cross-Origin-Opener-Policy": "same-origin",
};
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "frame-src https://challenges.cloudflare.com",
  "form-action 'self' https://checkout.stripe.com https://billing.stripe.com",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
].join("; ");

/**
 * Preview deployments are for the founder to review, never the public: the whole site sits behind
 * HTTP Basic auth (any username, PREVIEW_PASSWORD as the password) and is never indexed.
 * Without a password configured the preview refuses to serve at all, so test aids are never exposed.
 */
function previewGate(request: Request): Response | null {
  const pw = getEnv().PREVIEW_PASSWORD;
  if (!pw) return new Response("Preview is not configured: set the PREVIEW_PASSWORD secret.", { status: 503 });
  const h = request.headers.get("authorization") ?? "";
  if (h.startsWith("Basic ")) {
    try {
      const decoded = atob(h.slice(6));
      const given = decoded.slice(decoded.indexOf(":") + 1);
      if (timingSafeEqual(given, pw)) return null;
    } catch { /* fall through */ }
  }
  return new Response("Password required for the preview site.", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="ALA preview", charset="UTF-8"', "X-Robots-Tag": "noindex, nofollow" },
  });
}

/** Seconds a signed-out Insights page is served from the edge cache (publishing shows within this). */
const INSIGHTS_EDGE_TTL = 300;

function insightsEdgeCache(request: Request, url: URL, path: string, signedIn: boolean, consent: string | null) {
  if (!isProduction() || request.method !== "GET" || signedIn) return null;
  if (!(path === "/insights" || /^\/insights\/[a-z0-9-]{1,90}$/.test(path))) return null;
  // Referral arrivals and article previews are never cached.
  if (url.searchParams.has("ref") || url.searchParams.has("preview")) return null;
  const c = (globalThis as any).caches?.default as Cache | undefined;
  if (!c) return null;
  const key = new URL(url.toString());
  key.searchParams.set("__ala_consent", consent ?? "none");
  return { cache: c, key: new Request(key.toString(), { method: "GET" }) };
}

export const onRequest = defineMiddleware(async (ctx, next) => {
  const url = new URL(ctx.request.url);
  const path = url.pathname;
  // One public host: www (and any other alias of the live site) redirects permanently to APP_URL.
  if (isProduction() && getEnv().APP_URL) {
    const canonical = new URL(getEnv().APP_URL);
    // news. is the ALA Briefing sending domain (Resend); anyone who types it in goes to the home page.
    if (url.hostname === "news." + canonical.hostname) {
      return new Response(null, { status: 301, headers: { location: canonical.origin + "/", "cache-control": "public, max-age=86400" } });
    }
    if (url.hostname !== canonical.hostname && url.hostname === "www." + canonical.hostname) {
      return new Response(null, { status: 301, headers: { location: canonical.origin + path + url.search, "cache-control": "public, max-age=86400" } });
    }
  }
  // Stripe cannot send the preview password; the webhook verifies Stripe's signature itself.
  if (isPreview() && !((path === "/api/stripe/webhook" || path === "/api/resend/webhook") && ctx.request.method === "POST")) {
    const gate = previewGate(ctx.request);
    if (gate) return gate;
    rememberOrigin(url.origin);
  }
  if (STATIC.test(path)) return next();
  // Defence in depth: test aids never exist in production, whatever an individual route does.
  if (isProduction() && (path.startsWith("/api/dev/") || path.startsWith("/dev/"))) return new Response("Not found", { status: 404 });

  ctx.locals.user = null;
  ctx.locals.consent = null;
  ctx.locals.visitor = "";

  const consent = ctx.cookies.get("ala_consent")?.value;
  ctx.locals.consent = consent === "analytics" || consent === "essential" ? consent : null;

  try {
    ctx.locals.user = await getSessionUser(ctx.cookies);
  } catch (e) {
    console.error("session load failed", e);
  }

  // Visitor identity for first-party analytics.
  const ua = ctx.request.headers.get("user-agent") ?? "";
  if (ctx.locals.consent === "analytics") {
    let vid = ctx.cookies.get("ala_vid")?.value;
    if (!vid || vid.length > 64) {
      vid = randomToken(12);
      ctx.cookies.set("ala_vid", vid, { path: "/", httpOnly: true, sameSite: "lax", secure: isProduction(), maxAge: 60 * 60 * 24 * 365 });
    }
    ctx.locals.visitor = "c:" + vid;
  } else {
    const salt = getEnv().ANALYTICS_SALT || "ala";
    ctx.locals.visitor = "d:" + (await hmacHex(salt + londonDay(), clientIp(ctx.request) + "|" + ua)).slice(0, 20);
  }

  // Referral arrivals on any public page (?ref=CODE&c=campaign). Counted once per page load; the
  // referral is remembered only with analytics consent or for a signed-in account (see referrals.ts).
  const refCode = ctx.request.method === "GET" ? url.searchParams.get("ref") : null;
  if (refCode && !url.searchParams.has("rr") && /^[A-Za-z0-9]{3,24}$/.test(refCode) && !path.startsWith("/api/") && !path.startsWith("/r/") && !BOT_UA.test(ua)) {
    const already = ctx.cookies.get(REF_COOKIE)?.value;
    const seen = ctx.request.headers.get("sec-fetch-site") === "same-origin" && !!already;
    if (!seen) {
      try {
        await recordReferral({ request: ctx.request, cookies: ctx.cookies, code: refCode, destination: path, campaign: url.searchParams.get("c"), consent: ctx.locals.consent, visitor: ctx.locals.visitor, userId: ctx.locals.user?.id ?? null, source: path.startsWith("/partners/") ? "partner-page" : "link" });
      } catch (e) {
        console.error("referral failed", e);
      }
    }
  }

  // Signed-out Insights pages are the same for every visitor apart from the cookie banner, so they
  // are served from Cloudflare's edge cache for a few minutes instead of rebuilt on each visit.
  const edgeCache = insightsEdgeCache(ctx.request, url, path, !!ctx.locals.user, ctx.locals.consent);
  let response: Response;
  try {
    const hit = edgeCache ? await edgeCache.cache.match(edgeCache.key) : undefined;
    if (hit) {
      response = new Response(hit.body, hit);
      response.headers.set("Cache-Control", "public, max-age=0, must-revalidate");
      response.headers.set("X-Edge-Cache", "HIT");
    } else {
      response = await next();
      if (edgeCache && response.status === 200 && (response.headers.get("content-type") ?? "").includes("text/html") && !response.headers.has("set-cookie")) {
        const copy = new Response(response.clone().body, response);
        copy.headers.set("Cache-Control", `public, max-age=${INSIGHTS_EDGE_TTL}`);
        const put = edgeCache.cache.put(edgeCache.key, copy).catch(() => {});
        (ctx.locals as any).cfContext?.waitUntil ? (ctx.locals as any).cfContext.waitUntil(put) : await put;
        response.headers.set("Cache-Control", "public, max-age=0, must-revalidate");
        response.headers.set("X-Edge-Cache", "MISS");
      }
    }
  } catch (e) {
    // API routes answer unexpected errors as JSON (oversized bodies as 413) instead of an HTML 500.
    if (!path.startsWith("/api/")) throw e;
    const tooLarge = e instanceof Error && e.name === "BodyTooLargeError";
    if (!tooLarge) console.error("api error", path, e instanceof Error ? e.message : e);
    response = new Response(JSON.stringify({ ok: false, error: tooLarge ? "Request too large" : "Something went wrong. Please try again." }), {
      status: tooLarge ? 413 : 500, headers: { "content-type": "application/json; charset=utf-8" },
    });
  }

  for (const [k, v] of Object.entries(SECURITY_HEADERS)) response.headers.set(k, v);
  // HTTPS only, on every response (API, downloads and redirects as well as pages).
  if (isProduction()) response.headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  // API responses can carry personal data: never let a shared cache keep one unless the route opted in.
  if (path.startsWith("/api/") && !response.headers.has("Cache-Control")) response.headers.set("Cache-Control", "no-store");
  if (isPreview() || PRIVATE_PREFIXES.some((p) => (p.endsWith("/") ? path.startsWith(p) : path === p || path.startsWith(p + "/")))) response.headers.set("X-Robots-Tag", "noindex, nofollow");
  const ct = response.headers.get("content-type") ?? "";
  if (ct.includes("text/html")) {
    response.headers.set("Content-Security-Policy", CSP);
    const isPrivate = PRIVATE_PREFIXES.some((p) => (p.endsWith("/") ? path.startsWith(p) : path === p || path.startsWith(p + "/")));
    if (isPrivate || ctx.locals.user) {
      response.headers.set("Cache-Control", "private, no-store");
      if (isPrivate) response.headers.set("X-Robots-Tag", "noindex, nofollow");
    }
    // Visitor analytics count people, not scripts, scanners or the operations team.
    if (ctx.request.method === "GET" && response.status < 400 && looksLikeBrowserPageview(ctx.request.headers) && ctx.locals.user?.role !== "admin" && !path.startsWith("/api/") && !path.startsWith("/admin")) {
      const ref = ctx.request.headers.get("referer");
      const external = ref && !ref.startsWith(url.origin) ? ref : null;
      const p = track("pageview", { path, userId: ctx.locals.user?.id ?? null, visitor: ctx.locals.visitor, referrer: external, props: url.searchParams.get("utm_source") ? { utm: url.searchParams.get("utm_source") } : undefined });
      (ctx.locals as any).cfContext?.waitUntil ? (ctx.locals as any).cfContext.waitUntil(p) : await p;
      // A visit from an ALA Briefing link (?nl=<campaign id>) is counted against that edition, anonymously.
      const nl = url.searchParams.get("nl");
      if (nl && /^(nlc_[a-z0-9]{6,40}|flw_[a-z0-9_]{3,60})$/.test(nl)) {
        const c = import("~/lib/server/newsletter-public").then((m) => m.countNewsletterVisit(nl)).catch(() => {});
        (ctx.locals as any).cfContext?.waitUntil ? (ctx.locals as any).cfContext.waitUntil(c) : await c;
      }
    }
  }
  return response;
});
