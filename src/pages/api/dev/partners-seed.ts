import type { APIRoute } from "astro";
import { batch, run } from "~/lib/server/db";
import { getEnv, isProduction } from "~/lib/server/env";
import { newId } from "~/lib/server/crypto";
import { getSettings } from "~/lib/server/settings";
import { uniqueCode, raiseFlag } from "~/lib/server/partners";
import { commissionFor, DAY_MS } from "~/lib/engine/commission";

/**
 * Test aid (never in production): seed realistic affiliate-programme data for the admin journeys.
 * Signed-in administrators only. Creates, with a unique suffix:
 *   - a pending affiliate application with a moderate risk score and an open review flag;
 *   - an active affiliate with non-secret payout details, referral clicks and funnel events, three referred
 *     learner orders with paid payments, and their commission already approved (above the payout threshold);
 *   - an open code request from that affiliate.
 * Rows mirror what the real pipeline writes (order attributions, append-only commission entries with events).
 */
const handler: APIRoute = async ({ locals }) => {
  const out = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
  if (isProduction() || getEnv().EMAIL_PROVIDER === "resend") return new Response("Not found", { status: 404 });
  const u = locals.user;
  if (!u || u.role !== "admin") return out({ ok: false, error: "Sign in as an administrator first" }, 401);
  const s = await getSettings();
  const t = Date.now();
  const tag = Math.random().toString(36).slice(2, 7);

  // Pending application.
  const pendingId = newId("aff_");
  const pendingName = `Pending Applicant ${tag}`;
  await run(
    `INSERT INTO partners (id, kind, name, code, status, contact_email, country, website, channel, audience_type, methods, risk_score, risk_flags_json, terms_version, terms_accepted_at, email_verified_at, created_at, updated_at)
     VALUES (?, 'affiliate', ?, ?, 'pending', ?, 'United Kingdom', NULL, 'LinkedIn posts about legal careers', 'Career coaching', ?, 45, ?, ?, ?, ?, ?, ?)`,
    pendingId, pendingName, await uniqueCode(pendingName), `pending.${tag}@example.com`,
    "Posts on LinkedIn and a monthly newsletter for paralegals and legal assistants.", JSON.stringify(["No website or channel given", "Several applications from the same network today"]),
    s.affiliates.termsVersion, t - 2 * DAY_MS, t - 2 * DAY_MS, t - 2 * DAY_MS, t,
  );
  await raiseFlag(pendingId, "application-review", "warning", { score: 45, flags: ["Several applications from the same network today"] });

  // Active affiliate with approved commission.
  const affId = newId("aff_");
  const affName = `Seeded Affiliate ${tag}`;
  const code = await uniqueCode(affName);
  await run(
    `INSERT INTO partners (id, kind, name, code, status, contact_email, country, website, channel, audience_type, methods, risk_score, risk_flags_json, terms_version, terms_accepted_at,
       email_verified_at, approved_at, payout_method, payout_details_json, created_at, updated_at)
     VALUES (?, 'affiliate', ?, ?, 'active', ?, 'United Kingdom', ?, 'Blog', 'Legal careers content', ?, 5, '[]', ?, ?, ?, ?, 'manual-bank', ?, ?, ?)`,
    affId, affName, code, `affiliate.${tag}@example.com`, `https://careers-${tag}.example.com`, "Reviews and guides on my legal careers blog, with disclosure.",
    s.affiliates.termsVersion, t - 120 * DAY_MS, t - 120 * DAY_MS, t - 119 * DAY_MS,
    JSON.stringify({ holder: `${affName}`, bank: "Example Bank", accountLast4: "4321", sortCodeLast2: "07", updatedAt: t - 60 * DAY_MS }), t - 120 * DAY_MS, t,
  );
  const stmts: [string, ...unknown[]][] = [];
  for (let i = 0; i < 24; i++) {
    stmts.push(["INSERT INTO referral_clicks (id, partner_id, link_id, campaign, destination, visitor, ip_hash, referrer_host, suspicious, created_at) VALUES (?, ?, NULL, ?, '/first-day', ?, ?, ?, 0, ?)",
      newId("clk_"), affId, i % 3 ? "spring-guide" : null, `v${tag}${i % 18}`, `ip${tag}${i % 9}`, `careers-${tag}.example.com`, t - (40 - i) * DAY_MS]);
  }
  const products = ["certification", "complete", "certification"];
  for (let i = 0; i < products.length; i++) {
    const userId = newId("usr_");
    const at = t - (60 - i * 5) * DAY_MS;
    const product = products[i];
    const gross = product === "complete" ? s.pricing.completePence : s.pricing.certificationPence;
    const attId = newId("att_"), oatId = newId("oat_"), payId = newId("pay_"), comId = newId("com_");
    const bps = Math.round(s.affiliates.standardPercent * 100);
    const c = commissionFor({ grossPence: gross, vatRatePercent: s.affiliates.vatRatePercent, rateBps: bps, firstPayment: true });
    stmts.push(
      ["INSERT INTO users (id, email, name, role, status, created_at) VALUES (?, ?, ?, 'user', 'active', ?)", userId, `referred.${tag}.${i}@example.com`, `Referred Learner ${i + 1}`, at - DAY_MS],
      ["INSERT INTO attributions (id, partner_id, campaign, link_id, source, visitor, user_id, touched_at, expires_at, created_at) VALUES (?, ?, 'spring-guide', NULL, 'link', ?, ?, ?, ?, ?)", attId, affId, `v${tag}${i}`, userId, at - 2 * DAY_MS, at + 88 * DAY_MS, at - 2 * DAY_MS],
      ["INSERT INTO attribution_events (id, attribution_id, partner_id, campaign, event, product, created_at) VALUES (?, ?, ?, 'spring-guide', 'free_lesson_start', NULL, ?)", newId("aev_"), attId, affId, at - 2 * DAY_MS],
      ["INSERT INTO attribution_events (id, attribution_id, partner_id, campaign, event, product, created_at) VALUES (?, ?, ?, 'spring-guide', 'free_lesson_complete', NULL, ?)", newId("aev_"), attId, affId, at - 2 * DAY_MS + 3_600_000],
      ["INSERT INTO attribution_events (id, attribution_id, partner_id, campaign, event, product, created_at) VALUES (?, ?, ?, 'spring-guide', 'register', NULL, ?)", newId("aev_"), attId, affId, at - DAY_MS],
      ["INSERT INTO attribution_events (id, attribution_id, partner_id, campaign, event, product, created_at) VALUES (?, ?, ?, 'spring-guide', 'purchase', ?, ?)", newId("aev_"), attId, affId, product, at],
      ["INSERT INTO payments (id, user_id, kind, plan, amount_pence, refunded_pence, currency, status, provider, provider_ref, created_at) VALUES (?, ?, 'enrolment', ?, ?, 0, 'gbp', 'paid', 'mock', ?, ?)", payId, userId, product, gross, `seed_${payId}`, at],
      [`INSERT INTO order_attributions (id, user_id, order_key, partner_id, attribution_id, campaign, source, product, plan, discount_code, rate_bps, fixed_fee_pence, status, created_at)
        VALUES (?, ?, ?, ?, ?, 'spring-guide', 'link', ?, 'upfront', NULL, ?, 0, 'eligible', ?)`, oatId, userId, `enrolment:${product}`, affId, attId, product, bps, at],
      [`INSERT INTO commissions (id, partner_id, order_attribution_id, payment_id, entry_type, idem_key, product, gross_pence, net_pence, rate_bps, amount_pence, currency, status, occurred_at, eligible_at, approved_at, created_at, updated_at)
        VALUES (?, ?, ?, ?, 'accrual', ?, ?, ?, ?, ?, ?, 'gbp', 'approved', ?, ?, ?, ?, ?)`, comId, affId, oatId, payId, `accrual:${payId}`, product, gross, c.net, bps, c.amount, at, at + s.affiliates.holdDays * DAY_MS, at + s.affiliates.holdDays * DAY_MS, at, t],
      ["INSERT INTO commission_events (id, commission_id, from_status, to_status, actor_id, note, created_at) VALUES (?, ?, NULL, 'pending', NULL, 'Accrued on enrolment (seed)', ?)", newId("cev_"), comId, at],
      ["INSERT INTO commission_events (id, commission_id, from_status, to_status, actor_id, note, created_at) VALUES (?, ?, 'pending', 'approved', NULL, 'Holding period ended (seed)', ?)", newId("cev_"), comId, at + s.affiliates.holdDays * DAY_MS],
    );
  }
  await batch(stmts);
  await raiseFlag(affId, "code-request", "info", { percent: s.affiliates.allowedCodePercents[0] ?? 10, preferred: `${code}${s.affiliates.allowedCodePercents[0] ?? 10}`, purpose: "Newsletter readers", requestedAt: t });
  return out({ ok: true, pendingAffiliate: { id: pendingId, name: pendingName }, activeAffiliate: { id: affId, name: affName, code } });
};
export const GET = handler;
export const POST = handler;
