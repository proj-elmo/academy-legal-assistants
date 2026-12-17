import type { APIRoute } from "astro";
import { bad, json, readBody, sameOrigin } from "~/lib/web/http";
import { limitByIp, verifyTurnstile } from "~/lib/server/security";
import { BOT_UA, track } from "~/lib/server/analytics";
import { subscribe } from "~/lib/server/newsletter-public";
import { browserAttribution } from "~/lib/server/referrals";
import { first } from "~/lib/server/db";

/**
 * ALA Briefing sign-up. POST email, topics[], source, consent (required), plus the
 * Turnstile token when Turnstile is configured (sourceRef comes from the referral cookie). JSON requests get JSON; plain form posts (no
 * JavaScript) are redirected to the briefing page. The reply is the same whether or not the
 * address is already subscribed.
 */
export const POST: APIRoute = async ({ request, locals, redirect, cookies }) => {
  if (!sameOrigin(request)) return bad("Cross-origin request refused", 403);
  const isJson = (request.headers.get("content-type") ?? "").includes("application/json");
  const fail = (msg: string, status = 400) => (isJson ? bad(msg, status) : redirect(`/insights/briefing?error=${encodeURIComponent(msg)}#subscribe`, 303));
  if (!(await limitByIp(request, "nl-subscribe", 8, 3600))) return fail("Too many sign-ups from this connection. Please try again later.", 429);
  const b = await readBody(request).catch(() => ({} as Record<string, any>));
  if (b.website) return isJson ? json({ ok: true }) : redirect("/insights/briefing?status=check#subscribe", 303); // honeypot
  if (!(await verifyTurnstile(b["cf-turnstile-response"] ?? b.turnstile, request))) return fail("Please complete the security check.");
  const consent = b.consent === true || b.consent === "1" || b.consent === "on" || b.consent === "yes";
  // Partner or affiliate credit for the sign-up comes from this browser's live referral, never from the form.
  const attr = await browserAttribution(cookies).catch(() => null);
  const sourceRef = attr ? (await first<{ code: string }>("SELECT code FROM partners WHERE id = ?", attr.partner_id))?.code ?? null : null;
  const r = await subscribe({ email: String(b.email ?? ""), topics: b.topics ?? b["topics[]"], source: String(b.source ?? "insights"), sourceRef, consent, request, userId: locals.user?.id ?? null });
  if (!r.ok) return fail(r.error, r.status);
  if (!BOT_UA.test(request.headers.get("user-agent") ?? "")) {
    const source = String(b.source ?? "insights").slice(0, 120);
    const articleId = typeof b.articleId === "string" && /^[\w-]{3,64}$/.test(b.articleId) ? b.articleId : null;
    await track("ins_newsletter_signup", { path: source.startsWith("article:") ? `/insights/${source.slice(8)}` : "/insights", userId: locals.user?.id ?? null, visitor: locals.visitor, props: { source, articleId } });
  }
  return isJson ? json({ ok: true, message: "Check your inbox: we have sent a link to confirm your subscription." }) : redirect("/insights/briefing?status=check#subscribe", 303);
};
