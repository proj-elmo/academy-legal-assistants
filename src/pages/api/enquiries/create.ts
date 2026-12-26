import type { APIRoute } from "astro";
import { createEnquiry, parseEnquiry } from "~/lib/server/enquiries";
import { ipHash, limitByIp, verifyTurnstile } from "~/lib/server/security";
import { bad, flash, json, readBody, sameOrigin } from "~/lib/web/http";

/**
 * Public enquiry submission from a directory profile. Accepts a normal form post (redirects
 * back to the profile) or a fetch with Accept: application/json (returns JSON).
 * Neither party's email address is ever disclosed to the other.
 */
export const POST: APIRoute = async (ctx) => {
  if (!sameOrigin(ctx.request)) return bad("Cross-origin request refused", 403);
  const wantsJson = (ctx.request.headers.get("accept") ?? "").includes("application/json");
  let b: Record<string, any>;
  try { b = await readBody(ctx.request); } catch { return json({ ok: false, error: "Invalid request" }, 400); }
  const input = parseEnquiry(b);
  const back = `/directory/${encodeURIComponent(input.slug)}`;
  const done = (ok: boolean, message: string, status = ok ? 200 : 400) => {
    if (wantsJson) return json({ ok, ...(ok ? { message } : { error: message }) }, status);
    flash(ctx, message, ok ? "ok" : "bad");
    return ctx.redirect(`${back}${ok ? "?sent=1" : ""}#enquire`, 303);
  };
  if (!/^[a-z0-9-]{3,80}$/.test(input.slug)) return done(false, "Profile not found.", 404);
  const success = "Thank you — your enquiry has been sent. If the professional replies, you will receive their response by email.";
  // Honeypot: pretend success so bots learn nothing.
  if (b.website) return done(true, success);
  if (b.consent !== "on" && b.consent !== true) return done(false, "Please confirm you have read how your details are used.");
  if (!(await verifyTurnstile(b["cf-turnstile-response"], ctx.request))) return done(false, "We could not verify you are human. Please try again.", 403);
  if (!(await limitByIp(ctx.request, "enquiry", 5, 3600))) return done(false, "You have sent several enquiries recently. Please try again later.", 429);
  const r = await createEnquiry(input, await ipHash(ctx.request), ctx.locals.user?.id ?? null);
  if (!r.ok) return done(false, r.error, r.status ?? 400);
  return done(true, success);
};
