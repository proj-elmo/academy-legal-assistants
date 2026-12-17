import type { APIRoute } from "astro";
import { recordReferral } from "~/lib/server/referrals";
import { limitByIp } from "~/lib/server/security";

/**
 * Referral links: /r/<CODE>?to=/first-day&c=<campaign>&l=<link id>
 * Counts the click and, where the visitor has consented (or is signed in), remembers the referral,
 * then redirects to the chosen page with ?ref so a registration in this visit can be attributed
 * without any cookie.
 */
export const GET: APIRoute = async (ctx) => {
  const url = ctx.url;
  const code = String(ctx.params.code ?? "").slice(0, 24);
  const to = url.searchParams.get("to");
  const campaign = url.searchParams.get("c");
  if (!(await limitByIp(ctx.request, "ref-click", 120, 3600))) return ctx.redirect("/", 302);
  const r = await recordReferral({
    request: ctx.request, cookies: ctx.cookies, code, destination: to, campaign, linkId: url.searchParams.get("l"),
    consent: ctx.locals.consent, visitor: ctx.locals.visitor, userId: ctx.locals.user?.id ?? null,
  });
  const dest = new URL(r.destination, url.origin);
  if (r.partner) {
    dest.searchParams.set("ref", r.partner.code);
    if (campaign) dest.searchParams.set("c", campaign.slice(0, 40));
    dest.searchParams.set("rr", "1"); // already counted: the page must not count it again
  }
  return new Response(null, { status: 302, headers: { Location: dest.pathname + dest.search, "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
};
