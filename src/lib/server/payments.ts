import { batch, first, run } from "./db";
import { appUrl, getEnv, isProduction } from "./env";
import { hmacHex, newId, randomToken, timingSafeEqual } from "./crypto";
import { getSettings } from "./settings";
import { sendEmail } from "./email";
import { audit, raiseAlert } from "./security";
import { COURSE_ID, getMemberStatus } from "./status";
import { refreshProfileTier } from "./directory";
import { track } from "./analytics";
import { addMonths, fmtDate, fmtMoney } from "./time";

/**
 * Payments. Stripe Checkout (hosted) and Stripe Billing via the REST API (no SDK, so the
 * Worker bundle stays small). When PAYMENTS_MODE=mock (development / automated tests only,
 * refused in production) an equivalent signed local checkout is used so every flow can be
 * exercised end-to-end without network access. Both paths call the same fulfilment code.
 */

export type Plan = "monthly" | "annual";

export function paymentsMode(): "stripe" | "mock" {
  const e = getEnv();
  if (e.PAYMENTS_MODE === "mock" && !isProduction()) return "mock";
  return "stripe";
}

async function stripe<T = any>(method: "GET" | "POST" | "DELETE", path: string, params?: Record<string, string | number | boolean | undefined>, idempotencyKey?: string): Promise<T> {
  const key = getEnv().STRIPE_SECRET_KEY;
  if (!key) throw new Error("Stripe is not configured (STRIPE_SECRET_KEY missing)");
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(params ?? {})) if (v !== undefined) body.append(k, String(v));
  const url = `https://api.stripe.com/v1${path}${method === "GET" && params ? `?${body}` : ""}`;
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/x-www-form-urlencoded",
      ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
    },
    body: method === "GET" ? undefined : body,
  });
  const j = (await res.json()) as any;
  if (!res.ok) throw new Error(`Stripe ${path}: ${j?.error?.message ?? res.status}`);
  return j as T;
}

// ---------------------------------------------------------------- discount codes

export async function validateDiscount(code: string | null | undefined, product = "certification") {
  if (!code) return null;
  const c = await first<{ code: string; percent_off: number | null; amount_off_pence: number | null; max_redemptions: number | null; redemptions: number; expires_at: number | null; active: number; product: string }>(
    "SELECT * FROM discount_codes WHERE code = ? COLLATE NOCASE",
    code.trim(),
  );
  if (!c || !c.active || c.product !== product) return null;
  if (c.expires_at && c.expires_at < Date.now()) return null;
  if (c.max_redemptions !== null && c.redemptions >= c.max_redemptions) return null;
  return c;
}

export function applyDiscount(amount: number, d: { percent_off: number | null; amount_off_pence: number | null } | null) {
  if (!d) return amount;
  let a = amount;
  if (d.percent_off) a = Math.round(a * (1 - d.percent_off / 100));
  if (d.amount_off_pence) a -= d.amount_off_pence;
  return Math.max(0, a);
}

// ---------------------------------------------------------------- checkout

interface CheckoutUser { id: string; email: string; name: string; stripe_customer_id: string | null }

async function mockToken(payload: Record<string, unknown>) {
  const data = btoa(JSON.stringify({ ...payload, exp: Date.now() + 3_600_000, n: randomToken(8) }));
  const sig = await hmacHex(getEnv().CRON_SECRET || getEnv().ANALYTICS_SALT || "mock", data);
  return `${data}.${sig}`;
}

export async function readMockToken(token: string): Promise<Record<string, any> | null> {
  const [data, sig] = token.split(".");
  if (!data || !sig) return null;
  const expect = await hmacHex(getEnv().CRON_SECRET || getEnv().ANALYTICS_SALT || "mock", data);
  if (!timingSafeEqual(expect, sig)) return null;
  const p = JSON.parse(atob(data));
  return p.exp > Date.now() ? p : null;
}

export async function createEnrolmentCheckout(user: CheckoutUser, discountCode?: string | null): Promise<string> {
  const s = await getSettings();
  const d = await validateDiscount(discountCode);
  const amount = applyDiscount(s.pricing.certificationPence, d);
  await track("checkout_started", { userId: user.id, props: { product: "certification", amount } });
  if (paymentsMode() === "mock" || amount === 0) {
    if (amount === 0) {
      // A 100% discount needs no payment; fulfil directly.
      await fulfilEnrolment({ userId: user.id, amount: 0, provider: "mock", providerRef: `free_${newId()}`, discountCode: d?.code ?? null });
      return "/learn?enrolled=1";
    }
    return `/checkout/test?t=${encodeURIComponent(await mockToken({ kind: "enrolment", userId: user.id, amount, code: d?.code ?? null }))}`;
  }
  const session = await stripe("POST", "/checkout/sessions", {
    mode: "payment",
    "line_items[0][quantity]": 1,
    "line_items[0][price_data][currency]": s.pricing.currency,
    "line_items[0][price_data][unit_amount]": amount,
    "line_items[0][price_data][product_data][name]": "ALA Certified Legal Assistant — programme enrolment",
    "line_items[0][price_data][product_data][description]": "Full access to the ALA Certified Legal Assistant programme, assessments and final certification examination.",
    ...(user.stripe_customer_id ? { customer: user.stripe_customer_id } : { customer_email: user.email, customer_creation: "always" }),
    client_reference_id: user.id,
    "metadata[kind]": "enrolment",
    "metadata[user_id]": user.id,
    "metadata[discount_code]": d?.code ?? "",
    "payment_intent_data[metadata][kind]": "enrolment",
    "payment_intent_data[metadata][user_id]": user.id,
    success_url: appUrl("/checkout/success?session_id={CHECKOUT_SESSION_ID}"),
    cancel_url: appUrl("/pricing?cancelled=1"),
  });
  return session.url as string;
}

export async function createMembershipCheckout(user: CheckoutUser, plan: Plan): Promise<string> {
  const s = await getSettings();
  const st = await getMemberStatus(user.id);
  if (!st.certificate) throw new Error("Active Verification is available to ALA Certified Legal Assistants.");
  if (st.subscriptionActive && st.subscription?.status !== "canceled") throw new Error("You already have an active membership.");
  const amount = plan === "annual" ? s.pricing.annualPence : s.pricing.monthlyPence;
  await track("checkout_started", { userId: user.id, props: { product: `membership-${plan}`, amount } });
  if (paymentsMode() === "mock") return `/checkout/test?t=${encodeURIComponent(await mockToken({ kind: "subscription", userId: user.id, amount, plan }))}`;
  const session = await stripe("POST", "/checkout/sessions", {
    mode: "subscription",
    "line_items[0][quantity]": 1,
    "line_items[0][price_data][currency]": s.pricing.currency,
    "line_items[0][price_data][unit_amount]": amount,
    "line_items[0][price_data][recurring][interval]": plan === "annual" ? "year" : "month",
    "line_items[0][price_data][product_data][name]": `ALA Active Verification (${plan})`,
    ...(user.stripe_customer_id ? { customer: user.stripe_customer_id } : { customer_email: user.email }),
    client_reference_id: user.id,
    allow_promotion_codes: true,
    "metadata[kind]": "subscription",
    "metadata[user_id]": user.id,
    "metadata[plan]": plan,
    "subscription_data[metadata][user_id]": user.id,
    "subscription_data[metadata][plan]": plan,
    success_url: appUrl("/checkout/success?session_id={CHECKOUT_SESSION_ID}"),
    cancel_url: appUrl("/account/membership?cancelled=1"),
  });
  return session.url as string;
}

export async function billingPortalUrl(user: CheckoutUser): Promise<string> {
  if (paymentsMode() === "mock" || !user.stripe_customer_id) return "/account/membership";
  const p = await stripe("POST", "/billing_portal/sessions", { customer: user.stripe_customer_id, return_url: appUrl("/account/membership") });
  return p.url as string;
}

// ---------------------------------------------------------------- fulfilment (shared by Stripe webhooks and mock)

export async function fulfilEnrolment(o: { userId: string; amount: number; provider: string; providerRef: string; chargeRef?: string | null; discountCode?: string | null; customerId?: string | null }) {
  const exists = await first("SELECT id FROM payments WHERE provider = ? AND provider_ref = ?", o.provider, o.providerRef);
  if (exists) return; // idempotent
  const t = Date.now();
  const s = await getSettings();
  await batch([
    ["INSERT INTO payments (id, user_id, kind, amount_pence, currency, status, provider, provider_ref, charge_ref, created_at) VALUES (?, ?, 'enrolment', ?, ?, 'paid', ?, ?, ?, ?)",
      newId("pay_"), o.userId, o.amount, s.pricing.currency, o.provider, o.providerRef, o.chargeRef ?? null, t],
    ["INSERT INTO enrolments (id, user_id, course_id, status, source, amount_pence, currency, discount_code, provider_ref, created_at, updated_at) VALUES (?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(user_id, course_id) DO UPDATE SET status = 'active', updated_at = excluded.updated_at, provider_ref = excluded.provider_ref",
      newId("enr_"), o.userId, COURSE_ID, o.provider, o.amount, s.pricing.currency, o.discountCode ?? null, o.providerRef, t, t],
    ...(o.discountCode ? [["UPDATE discount_codes SET redemptions = redemptions + 1 WHERE code = ?", o.discountCode] as [string, ...unknown[]]] : []),
    ...(o.customerId ? [["UPDATE users SET stripe_customer_id = ? WHERE id = ? AND stripe_customer_id IS NULL", o.customerId, o.userId] as [string, ...unknown[]]] : []),
  ]);
  const u = await first<{ email: string; name: string }>("SELECT email, name FROM users WHERE id = ?", o.userId);
  await audit(o.userId, "enrolment.created", o.userId, { amount: o.amount, provider: o.provider });
  await track("purchase", { userId: o.userId, props: { product: "certification", amount: o.amount } });
  if (u) await sendEmail("enrolment", u.email, { name: u.name, amount: fmtMoney(o.amount, s.pricing.currency) }, o.userId);
}

/** Start the annual verification clock when a certified member first subscribes. */
async function initialiseVerification(userId: string) {
  const st = await getMemberStatus(userId);
  if (!st.certificate || st.verificationValid) return st;
  const twelve = addMonths(st.certificate.issued_at, 12);
  if (twelve > Date.now()) {
    const t = Date.now();
    await run(
      "INSERT INTO verifications (user_id, valid_from, valid_until, last_revalidated_at, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET valid_from = excluded.valid_from, valid_until = excluded.valid_until, last_revalidated_at = excluded.last_revalidated_at, updated_at = excluded.updated_at",
      userId, st.certificate.issued_at, twelve, st.certificate.issued_at, t,
    );
  }
  return getMemberStatus(userId);
}

export async function upsertSubscription(o: { userId: string; providerSubId: string; plan: Plan; status: string; periodEnd: number | null; cancelAtPeriodEnd: boolean; amount: number; customerId?: string | null }) {
  const t = Date.now();
  const prev = await first<{ status: string }>("SELECT status FROM subscriptions WHERE provider_sub_id = ?", o.providerSubId);
  await run(
    `INSERT INTO subscriptions (id, user_id, provider_sub_id, plan, status, current_period_end, cancel_at_period_end, amount_pence, created_at, updated_at, canceled_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(provider_sub_id) DO UPDATE SET status = excluded.status, current_period_end = excluded.current_period_end,
       cancel_at_period_end = excluded.cancel_at_period_end, plan = excluded.plan, updated_at = excluded.updated_at,
       canceled_at = COALESCE(subscriptions.canceled_at, excluded.canceled_at)`,
    newId("sub_"), o.userId, o.providerSubId, o.plan, o.status, o.periodEnd, o.cancelAtPeriodEnd ? 1 : 0, o.amount, t, t, o.status === "canceled" ? t : null,
  );
  if (o.customerId) await run("UPDATE users SET stripe_customer_id = ? WHERE id = ? AND stripe_customer_id IS NULL", o.customerId, o.userId);
  const u = await first<{ email: string; name: string }>("SELECT email, name FROM users WHERE id = ?", o.userId);
  let st = await getMemberStatus(o.userId);
  if (["active", "trialing"].includes(o.status) && prev?.status !== o.status && !(prev && ["active", "trialing"].includes(prev.status))) {
    st = await initialiseVerification(o.userId);
    await track("subscribe", { userId: o.userId, props: { plan: o.plan } });
    if (u) await sendEmail("membership", u.email, {
      name: u.name, plan: o.plan, needsRevalidation: st.verificationValid ? "no" : "yes", validUntil: fmtDate(st.verificationValidUntil),
    }, o.userId);
  }
  if (o.status === "canceled" && prev && prev.status !== "canceled") {
    await track("churn", { userId: o.userId, props: { plan: o.plan } });
    if (u) await sendEmail("subscription-cancelled", u.email, { name: u.name, until: o.periodEnd && o.periodEnd > t ? fmtDate(o.periodEnd) : "" }, o.userId);
  }
  if (o.status === "past_due" && prev?.status !== "past_due" && u) await sendEmail("payment-failed", u.email, { name: u.name }, o.userId);
  await audit(o.userId, "subscription.updated", o.providerSubId, { status: o.status, plan: o.plan });
  await refreshProfileTier(o.userId);
}

export async function recordSubscriptionPayment(o: { userId: string; plan: Plan; amount: number; provider: string; providerRef: string; chargeRef?: string | null }) {
  await run(
    "INSERT OR IGNORE INTO payments (id, user_id, kind, plan, amount_pence, status, provider, provider_ref, charge_ref, created_at) VALUES (?, ?, 'subscription', ?, ?, 'paid', ?, ?, ?, ?)",
    newId("pay_"), o.userId, o.plan, o.amount, o.provider, o.providerRef, o.chargeRef ?? null, Date.now(),
  );
}

export async function applyRefund(o: { provider: string; providerRef?: string | null; chargeRef?: string | null; refundedPence: number; full: boolean }) {
  const p = await first<{ id: string; user_id: string; kind: string; amount_pence: number }>(
    "SELECT id, user_id, kind, amount_pence FROM payments WHERE provider = ? AND (provider_ref = ? OR charge_ref = ?)",
    o.provider, o.providerRef ?? "", o.chargeRef ?? "",
  );
  if (!p) return false;
  const full = o.full || o.refundedPence >= p.amount_pence;
  await run("UPDATE payments SET refunded_pence = ?, status = ? WHERE id = ?", o.refundedPence, full ? "refunded" : "partially_refunded", p.id);
  if (full && p.kind === "enrolment") {
    await run("UPDATE enrolments SET status = 'refunded', updated_at = ? WHERE user_id = ? AND course_id = ?", Date.now(), p.user_id, COURSE_ID);
  }
  await audit(null, "payment.refunded", p.id, { full, refundedPence: o.refundedPence });
  return true;
}

export async function refundPayment(paymentId: string, actorId: string) {
  const p = await first<{ id: string; provider: string; provider_ref: string; amount_pence: number; status: string; kind: string }>("SELECT * FROM payments WHERE id = ?", paymentId);
  if (!p || p.status === "refunded") throw new Error("Payment not refundable");
  if (p.provider === "stripe") {
    const params: Record<string, string> = p.provider_ref.startsWith("pi_") ? { payment_intent: p.provider_ref } : {};
    if (!params.payment_intent) {
      const inv = await stripe("GET", `/invoices/${p.provider_ref}`);
      if (inv.payment_intent) params.payment_intent = inv.payment_intent;
      else if (inv.charge) params.charge = inv.charge;
    }
    await stripe("POST", "/refunds", params, `refund_${p.id}`);
    // The charge.refunded webhook applies the change; apply now too (idempotent).
  }
  await applyRefund({ provider: p.provider, providerRef: p.provider_ref, refundedPence: p.amount_pence, full: true });
  await audit(actorId, "admin.refund", paymentId);
}

export async function cancelSubscription(userId: string, atPeriodEnd = true) {
  const sub = await first<{ provider_sub_id: string; plan: Plan; current_period_end: number | null; amount_pence: number; status: string }>(
    "SELECT * FROM subscriptions WHERE user_id = ? ORDER BY updated_at DESC LIMIT 1",
    userId,
  );
  if (!sub) throw new Error("No subscription");
  if (sub.provider_sub_id.startsWith("sub_mock_") || paymentsMode() === "mock") {
    await upsertSubscription({ userId, providerSubId: sub.provider_sub_id, plan: sub.plan, status: atPeriodEnd ? sub.status : "canceled", periodEnd: sub.current_period_end, cancelAtPeriodEnd: atPeriodEnd, amount: sub.amount_pence });
    if (atPeriodEnd) {
      const u = await first<{ email: string; name: string }>("SELECT email, name FROM users WHERE id = ?", userId);
      if (u) await sendEmail("subscription-cancelled", u.email, { name: u.name, until: fmtDate(sub.current_period_end) }, userId);
    }
    return;
  }
  if (atPeriodEnd) await stripe("POST", `/subscriptions/${sub.provider_sub_id}`, { cancel_at_period_end: true });
  else await stripe("DELETE", `/subscriptions/${sub.provider_sub_id}`);
}

// ---------------------------------------------------------------- mock checkout completion

export async function completeMockCheckout(token: string, outcome: "paid" | "failed") {
  const p = await readMockToken(token);
  if (!p) throw new Error("Checkout session expired");
  if (outcome === "failed") {
    await track("checkout_failed", { userId: p.userId });
    return { kind: p.kind as string, ok: false };
  }
  const ref = `mock_${p.n}`;
  if (p.kind === "enrolment") {
    await fulfilEnrolment({ userId: p.userId, amount: p.amount, provider: "mock", providerRef: ref, discountCode: p.code });
  } else {
    const periodEnd = addMonths(Date.now(), p.plan === "annual" ? 12 : 1);
    await recordSubscriptionPayment({ userId: p.userId, plan: p.plan, amount: p.amount, provider: "mock", providerRef: ref });
    await upsertSubscription({ userId: p.userId, providerSubId: `sub_mock_${p.n}`, plan: p.plan, status: "active", periodEnd, cancelAtPeriodEnd: false, amount: p.amount });
  }
  return { kind: p.kind as string, ok: true };
}

// ---------------------------------------------------------------- Stripe webhooks

export async function verifyStripeSignature(payload: string, header: string | null, secret: string, toleranceS = 300): Promise<boolean> {
  if (!header) return false;
  const parts = Object.fromEntries(header.split(",").map((kv) => kv.split("=") as [string, string]).filter((x) => x.length === 2).map(([k, v]) => [k, v]));
  const sigs = header.split(",").filter((kv) => kv.startsWith("v1=")).map((kv) => kv.slice(3));
  const ts = Number(parts.t);
  if (!ts || !sigs.length) return false;
  if (Math.abs(Date.now() / 1000 - ts) > toleranceS) return false;
  const expected = await hmacHex(secret, `${ts}.${payload}`);
  return sigs.some((s) => timingSafeEqual(s, expected));
}

function subPeriodEnd(sub: any): number | null {
  const s = sub.current_period_end ?? sub.items?.data?.[0]?.current_period_end;
  return s ? s * 1000 : null;
}

async function syncStripeSubscription(subId: string, fallbackUserId?: string) {
  const sub = await stripe("GET", `/subscriptions/${subId}`);
  const userId = sub.metadata?.user_id || fallbackUserId;
  if (!userId) throw new Error(`Subscription ${subId} has no user`);
  const plan: Plan = sub.metadata?.plan === "annual" || sub.items?.data?.[0]?.price?.recurring?.interval === "year" ? "annual" : "monthly";
  await upsertSubscription({
    userId, providerSubId: sub.id, plan, status: sub.status, periodEnd: subPeriodEnd(sub), cancelAtPeriodEnd: !!sub.cancel_at_period_end,
    amount: sub.items?.data?.[0]?.price?.unit_amount ?? 0, customerId: typeof sub.customer === "string" ? sub.customer : sub.customer?.id,
  });
  return { userId, plan };
}

export async function handleStripeEvent(event: any): Promise<"processed" | "ignored" | "duplicate"> {
  const seen = await first<{ status: string }>("SELECT status FROM payment_events WHERE id = ?", event.id);
  if (seen && seen.status !== "failed") return "duplicate";
  await run("INSERT OR REPLACE INTO payment_events (id, type, received_at, status) VALUES (?, ?, ?, 'processing')", event.id, event.type, Date.now());
  let result: "processed" | "ignored" = "processed";
  try {
    const o = event.data.object;
    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded": {
        if (o.mode === "payment" && o.metadata?.kind === "enrolment" && o.payment_status === "paid") {
          await fulfilEnrolment({ userId: o.metadata.user_id, amount: o.amount_total, provider: "stripe", providerRef: o.payment_intent, discountCode: o.metadata.discount_code || null, customerId: o.customer });
        } else if (o.mode === "subscription" && o.subscription) {
          await syncStripeSubscription(o.subscription, o.metadata?.user_id);
        } else result = "ignored";
        break;
      }
      case "invoice.paid": {
        const subId = o.subscription ?? o.parent?.subscription_details?.subscription;
        if (!subId) { result = "ignored"; break; }
        const { userId, plan } = await syncStripeSubscription(subId);
        await recordSubscriptionPayment({ userId, plan, amount: o.amount_paid, provider: "stripe", providerRef: o.id, chargeRef: o.charge ?? null });
        break;
      }
      case "invoice.payment_failed": {
        const subId = o.subscription ?? o.parent?.subscription_details?.subscription;
        if (subId) await syncStripeSubscription(subId);
        await raiseAlert("payment-failed", "info", `Subscription payment failed (${o.customer_email ?? o.customer}).`);
        break;
      }
      case "customer.subscription.created":
      case "customer.subscription.updated":
      case "customer.subscription.deleted":
        await syncStripeSubscription(o.id);
        break;
      case "charge.refunded":
        await applyRefund({ provider: "stripe", providerRef: o.payment_intent, chargeRef: o.id, refundedPence: o.amount_refunded, full: o.refunded });
        break;
      case "charge.dispute.created":
        await run("UPDATE payments SET status = 'disputed' WHERE provider = 'stripe' AND (provider_ref = ? OR charge_ref = ?)", o.payment_intent ?? "", o.charge ?? "");
        await raiseAlert("payment-dispute", "critical", `Payment dispute opened for ${fmtMoney(o.amount)} (${o.reason}). Respond in the Stripe dashboard before the deadline.`, { charge: o.charge });
        break;
      default:
        result = "ignored";
    }
    await run("UPDATE payment_events SET status = ?, processed_at = ? WHERE id = ?", result, Date.now(), event.id);
    return result;
  } catch (e) {
    await run("UPDATE payment_events SET status = 'failed', error = ? WHERE id = ?", String(e).slice(0, 500), event.id);
    await raiseAlert("webhook-failure", "warning", `Stripe webhook ${event.type} failed: ${String(e).slice(0, 200)}`);
    throw e;
  }
}

/** Daily reconciliation: re-sync any subscription whose local state may be stale. */
export async function reconcileSubscriptions() {
  if (paymentsMode() === "mock" || !getEnv().STRIPE_SECRET_KEY) return 0;
  const rows = await import("./db").then((m) => m.all<{ provider_sub_id: string }>(
    "SELECT provider_sub_id FROM subscriptions WHERE provider_sub_id LIKE 'sub_%' AND provider_sub_id NOT LIKE 'sub_mock_%' AND status IN ('active','trialing','past_due') AND (current_period_end IS NULL OR current_period_end < ?) LIMIT 50",
    Date.now() + 86_400_000,
  ));
  for (const r of rows) {
    try { await syncStripeSubscription(r.provider_sub_id); } catch (e) { await raiseAlert("reconcile", "warning", `Could not reconcile ${r.provider_sub_id}: ${String(e).slice(0, 150)}`); }
  }
  return rows.length;
}
