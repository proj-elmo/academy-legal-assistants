/**
 * Commission ledger: accrual from collected payments, refund/chargeback adjustments, approval after the
 * holding period, payout batches and statements.
 *
 * Rules
 * - Commission is only ever created from a payment row the server recorded from a verified Stripe webhook
 *   (or mock checkout in test mode) — never from front-end events.
 * - Each payment accrues at most once (idem_key `accrual:<payment id>`); instalments accrue as each is collected.
 * - Amounts are on eligible net revenue: the amount actually collected (so after discounts), less VAT.
 * - History is append-only. Refunds and chargebacks add negative adjustment rows; statuses only move forward.
 */
import { all, batch, first, run } from "./db";
import { newId } from "./crypto";
import { audit, raiseAlert } from "./security";
import { getSettings } from "./settings";
import { sendEmail } from "./email";
import { appUrl } from "./env";
import { fmtMoney } from "./time";
import { effectiveTerms, getPartner, partnerTerms, programmeDefaults, raiseFlag, type PartnerRow } from "./partners";
import { resolveOrderReferral } from "./referrals";
import { DAY_MS, balances, commissionFor, payoutEligible, rateBps, refundReversal, termsActive, type CommissionStatus, type PaymentKind } from "../engine/commission";

export interface CommissionRow {
  id: string; partner_id: string; order_attribution_id: string; payment_id: string; entry_type: string; idem_key: string; product: string | null;
  gross_pence: number; net_pence: number; rate_bps: number; amount_pence: number; currency: string; status: CommissionStatus;
  occurred_at: number; eligible_at: number; approved_at: number | null; payout_id: string | null; note: string | null; created_at: number; updated_at: number;
}

interface PaymentRow { id: string; user_id: string; kind: string; plan: string | null; amount_pence: number; refunded_pence: number; currency: string; status: string; provider: string; provider_ref: string; created_at: number }

const SYNTHETIC = /^(dev[_-]|sample_|free_)/;

async function enrolments30d(partnerId: string, at: number) {
  const r = await first<{ n: number }>(
    "SELECT COUNT(DISTINCT order_attribution_id) AS n FROM commissions WHERE partner_id = ? AND entry_type = 'accrual' AND occurred_at > ? AND status NOT IN ('reversed')",
    partnerId, at - 30 * DAY_MS,
  );
  return r?.n ?? 0;
}

async function logStatus(commissionId: string, from: string | null, to: string, actorId: string | null, note?: string) {
  await run("INSERT INTO commission_events (id, commission_id, from_status, to_status, actor_id, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)", newId("cev_"), commissionId, from, to, actorId, note ?? null, Date.now());
}

/**
 * Lock the referral to an order when its first payment is collected. Returns the order attribution
 * (existing one for later instalments), or null when the order was not referred.
 */
export async function lockOrder(o: { userId: string; orderKey: string; product: string; plan: string; discountCode: string | null; at: number }) {
  const existing = await first<{ id: string; partner_id: string; status: string; rate_bps: number; fixed_fee_pence: number; product: string | null }>(
    "SELECT * FROM order_attributions WHERE user_id = ? AND order_key = ?", o.userId, o.orderKey,
  );
  if (existing) return existing;
  const ref = await resolveOrderReferral(o.userId, o.discountCode, o.at);
  if (!ref) return null;
  const partner = (await getPartner(ref.touch.partnerId))!;
  const s = await getSettings();
  const terms = partner.kind === "organisation" ? partnerTerms(partner) : {};
  let status = "eligible";
  let reason: string | null = null;
  if (ref.selfReferral) { status = "blocked"; reason = "Self-referral"; }
  else if (partner.kind === "organisation" && !termsActive(terms, o.at, o.product)) { status = "blocked"; reason = "Outside the agreed dates or products"; }
  const bps = rateBps(programmeDefaults(s), { kind: partner.kind, tier: partner.tier, commissionBps: partner.commission_bps, terms }, { kind: "enrolment", product: o.product, enrolments30d: await enrolments30d(partner.id, o.at) });
  const id = newId("oat_");
  await run(
    `INSERT OR IGNORE INTO order_attributions (id, user_id, order_key, partner_id, attribution_id, campaign, source, product, plan, discount_code, rate_bps, fixed_fee_pence, status, block_reason, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id, o.userId, o.orderKey, partner.id, ref.touch.attributionId ?? null, ref.touch.campaign ?? null, ref.touch.source, o.product, o.plan, o.discountCode, bps, terms.fixedFeePence ?? 0, status, reason, o.at,
  );
  if (ref.selfReferral) await raiseFlag(partner.id, "self-referral", "warning", { orderKey: o.orderKey });
  if (ref.touch.attributionId) await run(
    "INSERT OR IGNORE INTO attribution_events (id, attribution_id, partner_id, campaign, event, product, created_at) VALUES (?, ?, ?, ?, 'purchase', ?, ?)",
    newId("aev_"), ref.touch.attributionId, partner.id, ref.touch.campaign ?? null, o.product, o.at,
  );
  return first<{ id: string; partner_id: string; status: string; rate_bps: number; fixed_fee_pence: number; product: string | null }>("SELECT * FROM order_attributions WHERE user_id = ? AND order_key = ?", o.userId, o.orderKey);
}

/**
 * Accrue commission for one collected payment. Safe to call repeatedly (idempotent per payment).
 * `kind` distinguishes the first enrolment payment, later instalments and membership payments.
 */
export async function accrueForPayment(paymentId: string, opts: { kind: PaymentKind; product: string; plan: string; discountCode?: string | null; orderKey: string }) {
  try {
    const p = await first<PaymentRow>("SELECT * FROM payments WHERE id = ?", paymentId);
    if (!p || !p.user_id || p.amount_pence <= 0 || p.status !== "paid" || SYNTHETIC.test(p.provider_ref)) return null;
    if (await first("SELECT 1 FROM commissions WHERE idem_key = ?", `accrual:${p.id}`)) return null;
    const s = await getSettings();
    if (!s.affiliates.enabled) return null;
    // Membership payments only pay when a rate is configured, and only for members whose enrolment was referred.
    const isMembership = opts.kind === "membership-first" || opts.kind === "membership-renewal";
    const order = isMembership
      ? await first<{ id: string; partner_id: string; status: string; rate_bps: number; fixed_fee_pence: number; product: string | null }>("SELECT * FROM order_attributions WHERE user_id = ? AND order_key LIKE 'enrolment:%' ORDER BY created_at DESC LIMIT 1", p.user_id)
      : await lockOrder({ userId: p.user_id, orderKey: opts.orderKey, product: opts.product, plan: opts.plan, discountCode: opts.discountCode ?? null, at: p.created_at });
    if (!order || order.status !== "eligible") return null;
    const partner = await getPartner(order.partner_id);
    if (!partner || ["rejected", "closed"].includes(partner.status)) return null;
    let bps = order.rate_bps;
    if (isMembership) bps = rateBps(programmeDefaults(s), { kind: partner.kind, tier: partner.tier, commissionBps: partner.commission_bps, terms: partner.kind === "organisation" ? partnerTerms(partner) : null }, { kind: opts.kind, product: "membership" });
    if (bps <= 0 && !(order.fixed_fee_pence > 0 && opts.kind === "enrolment")) return null;
    const c = commissionFor({ grossPence: p.amount_pence, vatRatePercent: s.affiliates.vatRatePercent, rateBps: bps, fixedFeePence: order.fixed_fee_pence, firstPayment: opts.kind === "enrolment" });
    if (c.amount <= 0) return null;
    const { holdDays } = await effectiveTerms(partner);
    const t = Date.now();
    const id = newId("com_");
    const r = await run(
      `INSERT OR IGNORE INTO commissions (id, partner_id, order_attribution_id, payment_id, entry_type, idem_key, product, gross_pence, net_pence, rate_bps, amount_pence, currency, status, occurred_at, eligible_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'accrual', ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?)`,
      id, partner.id, order.id, p.id, `accrual:${p.id}`, isMembership ? "membership" : (order.product ?? opts.product), p.amount_pence, c.net, bps, c.amount, p.currency, p.created_at, p.created_at + holdDays * DAY_MS, t, t,
    );
    if (!(r.meta.changes ?? 0)) return null;
    await logStatus(id, null, "pending", null, `Accrued on ${opts.kind}`);
    await firstSuccessEmails(partner, opts.kind);
    return id;
  } catch (e) {
    await raiseAlert("commission-accrual", "warning", `Commission accrual failed for payment ${paymentId}: ${String(e).slice(0, 200)}`);
    return null;
  }
}

async function firstSuccessEmails(partner: PartnerRow, kind: PaymentKind) {
  if (kind !== "enrolment") return;
  const n = await first<{ n: number }>("SELECT COUNT(*) AS n FROM commissions WHERE partner_id = ? AND entry_type = 'accrual'", partner.id);
  if (n?.n === 1) await sendEmail("affiliate-first-enrolment", partner.contact_email, { name: partner.name, url: appUrl(partner.kind === "affiliate" ? "/affiliate/commissions" : `/partner/${partner.id}`) }, null);
}

/** Apply a refund (full or partial) to the commission on a payment, as a negative adjustment. */
export async function adjustForRefund(paymentId: string, kind: "refund" | "chargeback" = "refund") {
  const p = await first<PaymentRow>("SELECT * FROM payments WHERE id = ?", paymentId);
  if (!p) return;
  const accrual = await first<CommissionRow>("SELECT * FROM commissions WHERE idem_key = ?", `accrual:${p.id}`);
  if (!accrual) return;
  const reversed = await first<{ s: number }>("SELECT COALESCE(SUM(amount_pence), 0) AS s FROM commissions WHERE payment_id = ? AND entry_type IN ('refund','chargeback')", p.id);
  const refundedTotal = kind === "chargeback" ? p.amount_pence : p.refunded_pence;
  const delta = refundReversal({ paymentPence: p.amount_pence, refundedTotalPence: refundedTotal, accruedPence: accrual.amount_pence, alreadyReversedPence: reversed?.s ?? 0 });
  if (delta === 0) return;
  const t = Date.now();
  const full = refundedTotal >= p.amount_pence;
  // Unpaid commission on a fully refunded payment is simply reversed; otherwise the negative entry nets
  // against the partner's balance (and against future payouts when the commission was already paid).
  const unpaid = ["pending", "approved", "disputed"].includes(accrual.status);
  const entryStatus: CommissionStatus = full && unpaid ? "reversed" : accrual.status === "pending" ? "pending" : "approved";
  const id = newId("com_");
  const s = await getSettings();
  await run(
    `INSERT OR IGNORE INTO commissions (id, partner_id, order_attribution_id, payment_id, entry_type, idem_key, product, gross_pence, net_pence, rate_bps, amount_pence, currency, status, occurred_at, eligible_at, approved_at, note, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id, accrual.partner_id, accrual.order_attribution_id, p.id, kind, `${kind}:${p.id}:${refundedTotal}`, accrual.product,
    -Math.min(p.amount_pence, refundedTotal), -Math.round((Math.min(p.amount_pence, refundedTotal) * 100) / (100 + s.affiliates.vatRatePercent)),
    accrual.rate_bps, delta, accrual.currency, entryStatus, t, t, entryStatus === "approved" ? t : null,
    kind === "chargeback" ? "Chargeback" : full ? "Full refund" : "Partial refund", t, t,
  );
  await logStatus(id, null, entryStatus, null, kind);
  if (full && unpaid && accrual.status !== "reversed") {
    await run("UPDATE commissions SET status = 'reversed', updated_at = ? WHERE id = ?", t, accrual.id);
    await logStatus(accrual.id, accrual.status, "reversed", null, kind === "chargeback" ? "Chargeback" : "Payment refunded");
  }
}

/** A dispute holds the payment's unpaid commission until it is resolved. */
export async function holdForDispute(paymentId: string) {
  const rows = await all<CommissionRow>("SELECT * FROM commissions WHERE payment_id = ? AND entry_type = 'accrual' AND status IN ('pending','approved')", paymentId);
  for (const r of rows) {
    await run("UPDATE commissions SET status = 'disputed', updated_at = ? WHERE id = ?", Date.now(), r.id);
    await logStatus(r.id, r.status, "disputed", null, "Payment disputed");
  }
  const paid = await first<CommissionRow>("SELECT * FROM commissions WHERE payment_id = ? AND entry_type = 'accrual' AND status IN ('payable','paid')", paymentId);
  if (paid) await raiseFlag(paid.partner_id, "dispute-after-payout", "warning", { commission: paid.id });
}

/** Dispute closed: won → commission returns to pending; lost → chargeback adjustment. */
export async function resolveDispute(paymentId: string, won: boolean) {
  const rows = await all<CommissionRow>("SELECT * FROM commissions WHERE payment_id = ? AND entry_type = 'accrual' AND status = 'disputed'", paymentId);
  for (const r of rows) {
    if (won) {
      await run("UPDATE commissions SET status = 'pending', updated_at = ? WHERE id = ?", Date.now(), r.id);
      await logStatus(r.id, "disputed", "pending", null, "Dispute won");
    }
  }
  if (!won) await adjustForRefund(paymentId, "chargeback");
}

/** Move a commission between statuses by hand (administrator), with a reason. */
export async function setCommissionStatus(id: string, to: CommissionStatus, actorId: string, note: string) {
  const c = await first<CommissionRow>("SELECT * FROM commissions WHERE id = ?", id);
  if (!c) throw new Error("Commission not found");
  const allowed: Record<string, CommissionStatus[]> = {
    pending: ["approved", "disputed", "reversed"], approved: ["pending", "disputed", "reversed"], disputed: ["pending", "approved", "reversed"],
    payable: [], paid: [], reversed: [],
  };
  if (!allowed[c.status]?.includes(to)) throw new Error(`Cannot move a ${c.status} commission to ${to}`);
  await run("UPDATE commissions SET status = ?, approved_at = CASE WHEN ? = 'approved' THEN ? ELSE approved_at END, updated_at = ? WHERE id = ?", to, to, Date.now(), Date.now(), id);
  await logStatus(id, c.status, to, actorId, note);
  await audit(actorId, "commission.status", id, { from: c.status, to, note });
}

/** Manual adjustment (positive or negative), e.g. a goodwill correction agreed with a partner. */
export async function manualAdjustment(partnerId: string, amountPence: number, note: string, actorId: string) {
  const t = Date.now();
  const id = newId("com_");
  await run(
    `INSERT INTO commissions (id, partner_id, order_attribution_id, payment_id, entry_type, idem_key, product, gross_pence, net_pence, rate_bps, amount_pence, currency, status, occurred_at, eligible_at, approved_at, note, created_at, updated_at)
     VALUES (?, ?, 'manual', 'manual', 'manual', ?, NULL, 0, 0, 0, ?, 'gbp', 'approved', ?, ?, ?, ?, ?, ?)`,
    id, partnerId, `manual:${id}`, Math.round(amountPence), t, t, t, note.slice(0, 300), t, t,
  );
  await logStatus(id, null, "approved", actorId, note);
  await audit(actorId, "commission.manual", partnerId, { amountPence, note });
  return id;
}

// ------------------------------------------------------------------ automation

/**
 * Daily: approve commissions whose holding period has passed, unless the payment was refunded/disputed,
 * the partner is not active, or the partner has an open critical flag. Emails each partner a summary.
 */
export async function approveDue(now = Date.now()) {
  const due = await all<CommissionRow & { pstatus: string; payment_status: string | null }>(
    `SELECT c.*, p.status AS pstatus, pay.status AS payment_status FROM commissions c
     JOIN partners p ON p.id = c.partner_id LEFT JOIN payments pay ON pay.id = c.payment_id
     WHERE c.status = 'pending' AND c.eligible_at <= ?`, now,
  );
  const approvedBy = new Map<string, number>();
  for (const c of due) {
    if (c.pstatus !== "active") continue;
    if (c.payment_status && ["disputed", "refunded"].includes(c.payment_status) && c.entry_type === "accrual") continue;
    if (await first("SELECT 1 FROM partner_flags WHERE partner_id = ? AND status = 'open' AND severity = 'critical'", c.partner_id)) continue;
    await run("UPDATE commissions SET status = 'approved', approved_at = ?, updated_at = ? WHERE id = ? AND status = 'pending'", now, now, c.id);
    await logStatus(c.id, "pending", "approved", null, "Holding period ended");
    approvedBy.set(c.partner_id, (approvedBy.get(c.partner_id) ?? 0) + c.amount_pence);
  }
  for (const [pid, amount] of approvedBy) {
    const p = await getPartner(pid);
    if (p && amount > 0) await sendEmail("commission-approved", p.contact_email, { name: p.name, amount: fmtMoney(amount), url: appUrl(p.kind === "affiliate" ? "/affiliate/commissions" : `/partner/${p.id}/commissions`) }, null);
  }
  return { approved: due.length, partners: approvedBy.size };
}

export async function partnerBalances(partnerId: string) {
  const rows = await all<{ status: CommissionStatus; amount: number }>("SELECT status, SUM(amount_pence) AS amount FROM commissions WHERE partner_id = ? GROUP BY status", partnerId);
  return balances(rows);
}

/**
 * Prepare a payout batch (draft) for every active partner whose approved balance meets their threshold.
 * Approved commissions move to `payable` and are linked to the payout. Nothing is paid automatically:
 * an administrator approves the batch, exports it for bank transfer and marks it paid.
 */
export async function preparePayoutBatch(actorId: string | null, now = Date.now()) {
  const period = new Date(now).toISOString().slice(0, 7);
  const candidates = await all<{ partner_id: string; amount: number }>(
    "SELECT partner_id, SUM(amount_pence) AS amount FROM commissions WHERE status = 'approved' AND payout_id IS NULL GROUP BY partner_id HAVING SUM(amount_pence) > 0",
  );
  const batchId = newId("pbt_");
  let total = 0, count = 0;
  for (const c of candidates) {
    const p = await getPartner(c.partner_id);
    if (!p) continue;
    const { payoutThresholdPence } = await effectiveTerms(p);
    const elig = payoutEligible({ approvedPence: c.amount, thresholdPence: payoutThresholdPence, active: p.status === "active", hasPayoutDetails: !!p.payout_details_json && p.payout_method !== "none" });
    if (!elig.ok) continue;
    const payoutId = newId("pay_out_");
    const t = Date.now();
    await batch([
      ["INSERT INTO payouts (id, partner_id, batch_id, period, amount_pence, currency, status, method, created_at) VALUES (?, ?, ?, ?, ?, 'gbp', 'draft', ?, ?)", payoutId, p.id, batchId, period, c.amount, p.payout_method ?? "manual-bank", t],
      ["UPDATE commissions SET status = 'payable', payout_id = ?, updated_at = ? WHERE partner_id = ? AND status = 'approved' AND payout_id IS NULL", payoutId, t, p.id],
    ]);
    total += c.amount; count++;
  }
  if (!count) return null;
  await run("INSERT INTO payout_batches (id, period, status, total_pence, count, created_by, created_at) VALUES (?, ?, 'draft', ?, ?, ?, ?)", batchId, period, total, count, actorId, Date.now());
  await audit(actorId, "payout.batch_prepared", batchId, { total, count });
  return { batchId, total, count };
}

export async function approveBatch(batchId: string, actorId: string) {
  const t = Date.now();
  await batch([
    ["UPDATE payout_batches SET status = 'approved', approved_by = ?, approved_at = ? WHERE id = ? AND status = 'draft'", actorId, t, batchId],
    ["UPDATE payouts SET status = 'approved', approved_by = ?, approved_at = ? WHERE batch_id = ? AND status = 'draft'", actorId, t, batchId],
  ]);
  await audit(actorId, "payout.batch_approved", batchId);
}

/** Cancel a draft or approved batch: its commissions return to approved for the next batch. */
export async function cancelBatch(batchId: string, actorId: string) {
  const payouts = await all<{ id: string }>("SELECT id FROM payouts WHERE batch_id = ? AND status IN ('draft','approved','exported')", batchId);
  const t = Date.now();
  for (const p of payouts) {
    await batch([
      ["UPDATE commissions SET status = 'approved', payout_id = NULL, updated_at = ? WHERE payout_id = ? AND status = 'payable'", t, p.id],
      ["UPDATE payouts SET status = 'cancelled' WHERE id = ?", p.id],
    ]);
  }
  await run("UPDATE payout_batches SET status = 'cancelled' WHERE id = ?", batchId);
  await audit(actorId, "payout.batch_cancelled", batchId);
}

/** Record a payout as paid (after the bank transfer), mark its commissions paid and send the statement. */
export async function markPayoutPaid(payoutId: string, reference: string, actorId: string) {
  const po = await first<{ id: string; partner_id: string; amount_pence: number; status: string; period: string; batch_id: string | null }>("SELECT * FROM payouts WHERE id = ?", payoutId);
  if (!po || !["approved", "exported"].includes(po.status)) throw new Error("Only approved or exported payouts can be marked paid");
  const t = Date.now();
  const rows = await all<{ id: string }>("SELECT id FROM commissions WHERE payout_id = ? AND status = 'payable'", po.id);
  await batch([
    ["UPDATE payouts SET status = 'paid', paid_at = ?, reference = ? WHERE id = ?", t, reference.slice(0, 80), po.id],
    ["UPDATE commissions SET status = 'paid', updated_at = ? WHERE payout_id = ? AND status = 'payable'", t, po.id],
  ]);
  for (const r of rows) await logStatus(r.id, "payable", "paid", actorId, `Payout ${po.id}`);
  if (po.batch_id && !(await first("SELECT 1 FROM payouts WHERE batch_id = ? AND status NOT IN ('paid','cancelled')", po.batch_id))) {
    await run("UPDATE payout_batches SET status = 'paid' WHERE id = ?", po.batch_id);
  }
  const p = await getPartner(po.partner_id);
  if (p) await sendEmail("payout-paid", p.contact_email, { name: p.name, amount: fmtMoney(po.amount_pence), period: po.period, reference, url: appUrl(p.kind === "affiliate" ? "/affiliate/commissions" : `/partner/${p.id}/commissions`) }, null);
  await audit(actorId, "payout.paid", po.id, { reference });
}

/** Statement rows for a partner (no learner identity): ledger entries with product, amounts and status. */
export async function statement(partnerId: string, from = 0, to = Date.now()) {
  return all<{ id: string; occurred_at: number; entry_type: string; product: string | null; gross_pence: number; net_pence: number; rate_bps: number; amount_pence: number; status: string; eligible_at: number; payout_id: string | null; note: string | null; campaign: string | null }>(
    `SELECT c.id, c.occurred_at, c.entry_type, c.product, c.gross_pence, c.net_pence, c.rate_bps, c.amount_pence, c.status, c.eligible_at, c.payout_id, c.note, o.campaign
     FROM commissions c LEFT JOIN order_attributions o ON o.id = c.order_attribution_id
     WHERE c.partner_id = ? AND c.occurred_at >= ? AND c.occurred_at < ? ORDER BY c.occurred_at DESC`,
    partnerId, from, to,
  );
}

/** Hook for payments.ts: accrue for a freshly recorded payment, looked up by provider reference. */
export async function onPaymentRecorded(provider: string, providerRef: string, o: { kind: PaymentKind; product: string; plan: string; discountCode?: string | null; orderKey: string }) {
  const p = await first<{ id: string; user_id: string }>("SELECT id, user_id FROM payments WHERE provider = ? AND provider_ref = ?", provider, providerRef);
  if (!p) return;
  return accrueForPayment(p.id, o);
}

/** Hook for payments.ts: refunds and disputes. */
export async function onPaymentRefunded(paymentId: string) { await adjustForRefund(paymentId, "refund"); }
