import type { APIRoute } from "astro";
import { apiAdmin, readBody, json, bad } from "~/lib/web/http";
import { first } from "~/lib/server/db";
import { stripeTestClock } from "~/lib/server/payments";
import { audit, clean } from "~/lib/server/security";

/**
 * Pre-launch only: drive Stripe test clocks for a learner so later instalments and renewals can be
 * exercised. Refused in production and without a Stripe test key (see stripeTestClock).
 * Body: { action: "attach" | "fail-card" | "advance" | "status", email, days? }
 */
export const POST: APIRoute = async (ctx) => {
  const me = apiAdmin(ctx);
  if (me instanceof Response) return me;
  const b = await readBody(ctx.request);
  const email = clean(b.email, 200).toLowerCase();
  const u = await first<{ id: string }>("SELECT id FROM users WHERE email = ?", email);
  if (!u) return bad("No user with that email.", 404);
  try {
    const r = await stripeTestClock(clean(b.action, 20), u.id, Number(b.days) || 0);
    await audit(me.id, "admin.stripe_test_clock", u.id, { action: clean(b.action, 20), days: Number(b.days) || 0 }, ctx.request);
    return json({ ok: true, ...r });
  } catch (e) {
    return bad(e instanceof Error ? e.message : String(e), 400);
  }
};
