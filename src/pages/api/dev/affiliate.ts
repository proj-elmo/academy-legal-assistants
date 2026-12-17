import type { APIRoute } from "astro";
import { all, first, run } from "~/lib/server/db";
import { getEnv, isProduction } from "~/lib/server/env";
import { newId } from "~/lib/server/crypto";
import { uniqueCode } from "~/lib/server/partners";
import { adjustForRefund } from "~/lib/server/commissions";
import { fulfilEnrolment } from "~/lib/server/payments";
import { getSettings } from "~/lib/server/settings";
import { DAY_MS } from "~/lib/engine/commission";

/**
 * Test aid for the affiliate dashboard (never in production, never with the live email provider).
 * Acts on the signed-in user.
 *   POST /api/dev/affiliate                       make the user an active affiliate (creates the partner if needed)
 *        ?status=pending|suspended|unverified|rejected|closed&reason=...   set another status instead
 *        ?payout=1                                 also store a (non-secret) payout reference
 *        ?simulate=1                               add realistic referral activity over the last ~120 days:
 *            tracked links, clicks, funnel events, a partner promotional code, and referred purchases by new
 *            test learners through the real fulfilment path (fulfilEnrolment with a mock provider ref, so
 *            commission accrues via the ledger), then ages them: older commissions approved, the oldest paid
 *            in a payout, one fully and one partly refunded (negative adjustments).
 *        ?remove=1                                 detach the user from their affiliate account
 */
const handler: APIRoute = async ({ locals, url }) => {
  if (isProduction() || getEnv().EMAIL_PROVIDER === "resend") return new Response("Not found", { status: 404 });
  const u = locals.user;
  const out = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
  if (!u) return out({ ok: false, error: "Sign in first" }, 401);
  const t = Date.now();

  if (url.searchParams.get("remove")) {
    await run("DELETE FROM partner_members WHERE user_id = ? AND partner_id IN (SELECT id FROM partners WHERE kind = 'affiliate')", u.id);
    return out({ ok: true, removed: true });
  }

  let p = await first<{ id: string; code: string }>("SELECT p.id, p.code FROM partner_members m JOIN partners p ON p.id = m.partner_id WHERE m.user_id = ? AND p.kind = 'affiliate' LIMIT 1", u.id);
  const s = await getSettings();
  if (!p) {
    const id = newId("ptn_");
    const code = await uniqueCode(u.name);
    await run(
      `INSERT INTO partners (id, kind, name, code, status, contact_email, country, website, channel, audience_type, risk_score, terms_version, terms_accepted_at, email_verified_at, approved_at, created_at, updated_at)
       VALUES (?, 'affiliate', ?, ?, 'active', ?, 'GB', 'https://example.com', 'LinkedIn and a newsletter', 'Legal careers content', 0, ?, ?, ?, ?, ?, ?)`,
      id, u.name, code, u.email, s.affiliates.termsVersion, t, t, t, t, t,
    );
    await run("INSERT INTO partner_members (partner_id, user_id, role, created_at) VALUES (?, ?, 'owner', ?)", id, u.id, t);
    p = { id, code };
  }
  const status = url.searchParams.get("status") ?? "active";
  if (!["active", "pending", "suspended", "unverified", "rejected", "closed"].includes(status)) return out({ ok: false, error: "Unknown status" }, 400);
  await run("UPDATE partners SET status = ?, status_reason = ?, updated_at = ? WHERE id = ?", status, url.searchParams.get("reason"), t, p.id);
  if (url.searchParams.get("payout")) {
    await run("UPDATE partners SET payout_method = 'manual-bank', payout_details_json = ? WHERE id = ?", JSON.stringify({ holder: u.name, bank: "Example Bank", accountLast4: "1234", sortCodeLast2: "56", updatedAt: t }), p.id);
  }

  let simulated: unknown = null;
  if (url.searchParams.get("simulate")) {
    if (status !== "active") await run("UPDATE partners SET status = 'active' WHERE id = ?", p.id);
    simulated = await simulate(p.id, p.code, t);
    if (status !== "active") await run("UPDATE partners SET status = ? WHERE id = ?", status, p.id);
  }
  return out({ ok: true, partnerId: p.id, code: p.code, status, simulated });
};

async function simulate(partnerId: string, code: string, t: number) {
  const s = await getSettings();
  // Deterministic pseudo-random sequence so repeated runs look alike.
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const campaigns = ["newsletter-dec", "linkedin-launch", "blog-sidebar", null];
  const links: string[] = [];
  for (const [dest, camp, label] of [["/first-day", "newsletter-dec", "December newsletter"], ["/qualification", "linkedin-launch", "LinkedIn launch post"], ["/", "blog-sidebar", "Blog sidebar"]] as const) {
    const id = newId("lnk_");
    await run("INSERT INTO referral_links (id, partner_id, destination, campaign, label, archived, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)", id, partnerId, dest, camp, label, t - 125 * DAY_MS);
    links.push(id);
  }
  let clicks = 0, funnelVisitors = 0;
  for (let d = 120; d >= 0; d--) {
    const day = t - d * DAY_MS;
    const n = Math.floor(rnd() * (d < 30 ? 14 : 8)) + (d % 7 === 2 ? 6 : 0);
    for (let i = 0; i < n; i++) {
      const ci = Math.floor(rnd() * campaigns.length);
      const at = day - Math.floor(rnd() * 20) * 3_600_000;
      const visitor = `sim-${partnerId.slice(-4)}-${d}-${i}`;
      await run(
        "INSERT INTO referral_clicks (id, partner_id, link_id, campaign, destination, visitor, ip_hash, referrer_host, suspicious, created_at) VALUES (?, ?, ?, ?, '/', ?, 'sim', 'example.com', 0, ?)",
        newId("rck_"), partnerId, ci < 3 ? links[ci] : null, campaigns[ci], visitor, at,
      );
      clicks++;
      if (rnd() < 0.42) {
        const aid = newId("att_");
        await run("INSERT INTO attributions (id, partner_id, campaign, link_id, source, visitor, user_id, touched_at, expires_at, created_at) VALUES (?, ?, ?, ?, 'link', ?, NULL, ?, ?, ?)",
          aid, partnerId, campaigns[ci], ci < 3 ? links[ci] : null, visitor, at, at + 90 * DAY_MS, at);
        funnelVisitors++;
        const steps = ["free_lesson_start", "free_lesson_complete", "register"];
        const reach = rnd() < 0.55 ? (rnd() < 0.6 ? (rnd() < 0.5 ? 3 : 2) : 1) : 1;
        for (let k = 0; k < reach; k++) {
          await run("INSERT OR IGNORE INTO attribution_events (id, attribution_id, partner_id, campaign, event, product, created_at) VALUES (?, ?, ?, ?, ?, NULL, ?)", newId("aev_"), aid, partnerId, campaigns[ci], steps[k], at + (k + 1) * 600_000);
        }
      }
    }
  }
  // A promotional code issued to the partner by an administrator.
  await run("INSERT OR IGNORE INTO discount_codes (code, description, percent_off, product, max_redemptions, redemptions, active, created_at, partner_id) VALUES (?, ?, 10, 'certification', 200, 3, 1, ?, ?)",
    `${code}10`.slice(0, 20), "Affiliate code (test data)", t - 60 * DAY_MS, partnerId);

  // Referred purchases by new test learners, through the real fulfilment and commission path.
  const ages = [112, 96, 74, 58, 41, 33, 19, 11, 6, 2];
  const made: { paymentId: string; age: number }[] = [];
  for (let i = 0; i < ages.length; i++) {
    const uid = newId("usr_");
    const ci = i % 3;
    await run("INSERT INTO users (id, email, name, created_at, email_verified_at) VALUES (?, ?, ?, ?, ?)", uid, `referred.${uid}@example.com`, `Referred Learner ${i + 1}`, t, t);
    const aid = newId("att_");
    await run("INSERT INTO attributions (id, partner_id, campaign, link_id, source, visitor, user_id, touched_at, expires_at, created_at) VALUES (?, ?, ?, ?, 'link', NULL, ?, ?, ?, ?)",
      aid, partnerId, campaigns[ci], links[ci], uid, t - 60_000, t + 90 * DAY_MS, t - 60_000);
    await run("INSERT OR IGNORE INTO attribution_events (id, attribution_id, partner_id, campaign, event, product, created_at) VALUES (?, ?, ?, ?, 'register', NULL, ?)", newId("aev_"), aid, partnerId, campaigns[ci], t - 30_000);
    const complete = i % 3 === 1;
    const ref = `mock_aff_${uid}`;
    await fulfilEnrolment({ userId: uid, amount: complete ? s.pricing.completePence : s.pricing.certificationPence, provider: "mock", providerRef: ref, product: complete ? "complete" : "certification", plan: "upfront" });
    const pay = await first<{ id: string }>("SELECT id FROM payments WHERE provider = 'mock' AND provider_ref = ?", ref);
    if (pay) made.push({ paymentId: pay.id, age: ages[i] });
  }
  // Age the history: shift each purchase back in time, approve those past the holding period, pay the oldest.
  for (const m of made) {
    const shift = m.age * DAY_MS;
    await run("UPDATE payments SET created_at = created_at - ? WHERE id = ?", shift, m.paymentId);
    await run("UPDATE commissions SET occurred_at = occurred_at - ?, eligible_at = eligible_at - ?, created_at = created_at - ? WHERE payment_id = ?", shift, shift, shift, m.paymentId);
    await run("UPDATE order_attributions SET created_at = created_at - ? WHERE id IN (SELECT order_attribution_id FROM commissions WHERE payment_id = ?)", shift, m.paymentId);
    await run("UPDATE attribution_events SET created_at = created_at - ? WHERE event IN ('purchase','register') AND attribution_id IN (SELECT o.attribution_id FROM order_attributions o JOIN commissions c ON c.order_attribution_id = o.id WHERE c.payment_id = ?)", shift, m.paymentId);
  }
  await run("UPDATE commissions SET status = 'approved', approved_at = eligible_at, updated_at = ? WHERE partner_id = ? AND status = 'pending' AND eligible_at <= ?", t, partnerId, t);
  const oldest = made.filter((m) => m.age >= 90).map((m) => m.paymentId);
  if (oldest.length) {
    const rows = await all<{ amount_pence: number }>(`SELECT amount_pence FROM commissions WHERE payment_id IN (${oldest.map(() => "?").join(",")}) AND status = 'approved'`, ...oldest);
    const amount = rows.reduce((a, r) => a + r.amount_pence, 0);
    const payoutId = newId("pay_out_");
    const paidAt = t - 55 * DAY_MS;
    await run("INSERT INTO payouts (id, partner_id, batch_id, period, amount_pence, currency, status, method, reference, created_at, approved_at, paid_at) VALUES (?, ?, NULL, ?, ?, 'gbp', 'paid', 'manual-bank', ?, ?, ?, ?)",
      payoutId, partnerId, new Date(paidAt).toISOString().slice(0, 7), amount, `ALA-${payoutId.slice(-6).toUpperCase()}`, paidAt - 3 * DAY_MS, paidAt - 2 * DAY_MS, paidAt);
    await run(`UPDATE commissions SET status = 'paid', payout_id = ?, updated_at = ? WHERE payment_id IN (${oldest.map(() => "?").join(",")}) AND status = 'approved'`, payoutId, t, ...oldest);
  }
  // One refunded purchase (approved commission): a negative adjustment row.
  const refunded = made.find((m) => m.age === 41);
  if (refunded) {
    await run("UPDATE payments SET refunded_pence = amount_pence, status = 'refunded' WHERE id = ?", refunded.paymentId);
    await adjustForRefund(refunded.paymentId, "refund");
  }
  // And one partial refund on an approved commission: a negative approved adjustment that nets off the balance.
  const partial = made.find((m) => m.age === 58);
  if (partial) {
    await run("UPDATE payments SET refunded_pence = amount_pence / 2, status = 'partially_refunded' WHERE id = ?", partial.paymentId);
    await adjustForRefund(partial.paymentId, "refund");
  }
  return { links: links.length, clicks, funnelVisitors, purchases: made.length };
}

export const GET = handler;
export const POST = handler;
