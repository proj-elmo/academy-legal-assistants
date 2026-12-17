import type { APIRoute } from "astro";
import { all, first, run } from "~/lib/server/db";
import { getEnv, isProduction } from "~/lib/server/env";
import { applyRefund } from "~/lib/server/payments";
import { affiliateFor } from "~/lib/server/partners";

/**
 * Test aid for the referral → commission → payout journey (never in production).
 *   ?action=refund&pence=N   refund N pence (default: all) of the signed-in user's latest paid payment,
 *                            through the same applyRefund path the payment webhooks use
 *   ?action=age              make the signed-in affiliate's pending commission due (holding period passed)
 *   ?action=state            the signed-in affiliate's ledger and payouts
 */
const handler: APIRoute = async ({ locals, url }) => {
  if (isProduction() || getEnv().EMAIL_PROVIDER === "resend") return new Response("Not found", { status: 404 });
  const out = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
  const u = locals.user;
  if (!u) return out({ ok: false, error: "Sign in first" }, 401);
  const action = url.searchParams.get("action") ?? "state";

  if (action === "refund") {
    const p = await first<{ provider: string; provider_ref: string; amount_pence: number }>(
      "SELECT provider, provider_ref, amount_pence FROM payments WHERE user_id = ? AND status = 'paid' ORDER BY created_at DESC LIMIT 1", u.id);
    if (!p) return out({ ok: false, error: "No paid payment" }, 404);
    const pence = Math.min(p.amount_pence, Number(url.searchParams.get("pence") ?? p.amount_pence));
    const ok = await applyRefund({ provider: p.provider, providerRef: p.provider_ref, refundedPence: pence, full: pence >= p.amount_pence });
    return out({ ok, refundedPence: pence, of: p.amount_pence });
  }

  const aff = await affiliateFor(u.id);
  if (!aff) return out({ ok: false, error: "Not an affiliate" }, 404);
  if (action === "age") {
    await run("UPDATE commissions SET eligible_at = ? WHERE partner_id = ? AND status = 'pending'", Date.now() - 1000, aff.id);
    return out({ ok: true });
  }
  const ledger = await all<{ entry_type: string; status: string; amount_pence: number; product: string; payout_id: string | null }>(
    "SELECT entry_type, status, amount_pence, product, payout_id FROM commissions WHERE partner_id = ? ORDER BY occurred_at, created_at", aff.id);
  const payouts = await all<{ id: string; status: string; amount_pence: number; batch_id: string | null }>(
    "SELECT id, status, amount_pence, batch_id FROM payouts WHERE partner_id = ? ORDER BY created_at", aff.id);
  return out({ ok: true, partnerId: aff.id, code: aff.code, ledger, payouts });
};

export const GET = handler;
export const POST = handler;
