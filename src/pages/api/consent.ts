import type { APIRoute } from "astro";
import { run } from "~/lib/server/db";
import { isProduction } from "~/lib/server/env";
import { bad, json, readBody, sameOrigin } from "~/lib/web/http";
import { recordReferral } from "~/lib/server/referrals";
import { limitByIp } from "~/lib/server/security";

export const POST: APIRoute = async (ctx) => {
  if (!sameOrigin(ctx.request)) return bad("Forbidden", 403);
  if (!(await limitByIp(ctx.request, "consent", 60, 3600))) return bad("Too many requests", 429);
  const b = await readBody(ctx.request);
  const choice = b.choice === "analytics" ? "analytics" : "essential";
  ctx.cookies.set("ala_consent", choice, { path: "/", maxAge: 60 * 60 * 24 * 180, sameSite: "lax", secure: isProduction(), httpOnly: false });
  if (choice === "essential") ctx.cookies.delete("ala_vid", { path: "/" });
  await run("INSERT INTO consent_records (visitor, choice, policy_version, created_at) VALUES (?, ?, ?, ?)", ctx.locals.user ? "u:" + ctx.locals.user.id : ctx.locals.visitor, choice, "2026-12", Date.now());
  // A visitor who arrived through a referral and now accepts analytics cookies: remember the referral.
  if (choice === "analytics" && typeof b.page === "string") {
    try {
      const page = new URL(b.page.slice(0, 300), ctx.url.origin);
      const code = page.searchParams.get("ref");
      if (code && /^[A-Za-z0-9]{3,24}$/.test(code)) {
        await recordReferral({ request: ctx.request, cookies: ctx.cookies, code, destination: page.pathname, campaign: page.searchParams.get("c"), consent: "analytics", visitor: ctx.locals.visitor, userId: ctx.locals.user?.id ?? null, source: page.pathname.startsWith("/partners/") ? "partner-page" : "link", countClick: false });
      }
    } catch { /* ignore malformed page */ }
  }
  return json({ ok: true, choice });
};
