import { all, batch, first, run } from "./db";
import { appUrl, getEnv, isProduction } from "./env";
import { hmacHex, newId, randomToken, sha256Hex, timingSafeEqual } from "./crypto";
import { getSettings, type Settings } from "./settings";
import { sendEmail } from "./email";
import { audit, raiseAlert } from "./security";
import { COURSE_ID, getMemberStatus } from "./status";
import { refreshProfileTier } from "./directory";
import { track } from "./analytics";
import { addMonths, fmtDate, fmtMoney, DAY_MS } from "./time";
import { instalmentSchedule } from "../engine/pricing";

/**
 * Payments. Stripe Checkout (hosted) and Stripe Billing via the REST API (no SDK, so the
 * Worker bundle stays small). When PAYMENTS_MODE=mock (development / automated tests only,
 * refused in production) an equivalent signed local checkout is used so every flow can be
 * exercised end-to-end without network access. Both paths call the same fulfilment code.
 *
 * Products: "ALA Certification" (one-off) and "ALA Complete" (certification plus the first
 * months of membership, starting on certification). Complete can be paid upfront or in equal
 * interest-free monthly instalments collected by a Stripe subscription that is cancelled as
 * soon as the last instalment is paid.
 */

export type Plan = "monthly" | "annual";
export type Product = "certification" | "complete";
export type PayPlan = "upfront" | "instalments";

export const PRODUCT_NAMES: Record<Product, string> = { certification: "ALA Certification", complete: "ALA Complete" };

/** Days after an instalment falls due before the learner is treated as in arrears without a failure notice. */
const ARREARS_GRACE_DAYS = 7;

export function paymentsMode(): "stripe" | "mock" {
  const e = getEnv();
  if (e.PAYMENTS_MODE === "mock" && !isProduction()) return "mock";
  return "stripe";
}

async function stripe<T = any>(method: "GET" | "POST" | "DELETE", path: string, params?: Record<string, string | number | boolean | undefined>, idempotencyKey?: string): Promise<T> {
  const key = getEnv().STRIPE_SECRET_KEY;
  if (!key) throw new Error("Stripe is not configured (STRIPE_SECRET_KEY missing)");
  // Live payments need founder approval and a production deployment: a live key anywhere else is refused.
  if (/^(sk|rk)_live_/.test(key) && !isProduction()) throw new Error("A live Stripe key is configured outside production; use a test key (sk_test_) here.");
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

/**
 * The stored Stripe customer, if it exists in the current Stripe mode. A customer created with a
 * test key does not exist for the live key (and a customer deleted in Stripe is gone): such an id is
 * cleared, so checkout falls back to the email address and Stripe creates a new customer.
 */
async function currentStripeCustomer<U extends { id: string; stripe_customer_id: string | null }>(user: U): Promise<U> {
  if (!user.stripe_customer_id) return user;
  try {
    const c = await stripe<{ deleted?: boolean }>("GET", `/customers/${user.stripe_customer_id}`);
    if (!c.deleted) return user;
  } catch (e) {
    if (!/No such customer/i.test(e instanceof Error ? e.message : "")) throw e;
  }
  await run("UPDATE users SET stripe_customer_id = NULL WHERE id = ? AND stripe_customer_id = ?", user.id, user.stripe_customer_id);
  await audit(null, "stripe.customer_cleared", user.id, { reason: "not found in current Stripe mode" });
  return { ...user, stripe_customer_id: null };
}

// ---------------------------------------------------------------- Stripe test clocks (test mode only)
/**
 * Pre-launch testing of later instalments and renewals. Puts a learner's Stripe customer on a test
 * clock so time can be moved forward. Refused in production and with anything but a test key.
 */
export async function stripeTestClock(action: string, userId: string, days = 0): Promise<Record<string, unknown>> {
  const key = getEnv().STRIPE_SECRET_KEY ?? "";
  if (isProduction() || !key.startsWith("sk_test_") || paymentsMode() !== "stripe") throw new Error("Test clocks are available only with a Stripe test key outside production.");
  const user = await first<{ id: string; email: string; name: string; stripe_customer_id: string | null }>("SELECT id, email, name, stripe_customer_id FROM users WHERE id = ?", userId);
  if (!user) throw new Error("No such user.");
  const customer = async () => {
    if (!user.stripe_customer_id) throw new Error("This user has no Stripe customer yet. Run 'attach' first.");
    return stripe("GET", `/customers/${user.stripe_customer_id}`);
  };
  if (action === "attach") {
    if (user.stripe_customer_id) {
      const c = await customer();
      if (c.test_clock) return { clock: idOf(c.test_clock), customer: c.id, already: true };
      throw new Error("This user already has a Stripe customer without a test clock. Use a new test account.");
    }
    const clock = await stripe("POST", "/test_helpers/test_clocks", { frozen_time: Math.floor(Date.now() / 1000), name: `ALA test ${user.email}`.slice(0, 300) });
    const c = await stripe("POST", "/customers", { email: user.email, name: user.name, test_clock: clock.id, "metadata[user_id]": user.id });
    await run("UPDATE users SET stripe_customer_id = ? WHERE id = ?", c.id, user.id);
    return { clock: clock.id, customer: c.id, frozen_time: clock.frozen_time };
  }
  const c = await customer();
  const clockId = idOf(c.test_clock);
  if (!clockId) throw new Error("This user's Stripe customer is not on a test clock.");
  if (action === "fail-card") {
    // pm_card_chargeCustomerFail attaches successfully, then every charge on it is declined.
    const pm = await stripe("POST", "/payment_methods/pm_card_chargeCustomerFail/attach", { customer: c.id });
    await stripe("POST", `/customers/${c.id}`, { "invoice_settings[default_payment_method]": pm.id });
    const subs = await stripe("GET", "/subscriptions", { customer: c.id, status: "all", limit: 10 });
    for (const sub of subs.data ?? []) if (!["canceled", "incomplete_expired"].includes(sub.status)) await stripe("POST", `/subscriptions/${sub.id}`, { default_payment_method: pm.id });
    return { payment_method: pm.id, subscriptions: (subs.data ?? []).length };
  }
  if (action === "advance") {
    const clock = await stripe("GET", `/test_helpers/test_clocks/${clockId}`);
    if (clock.status !== "ready") throw new Error(`The test clock is ${clock.status}; wait until it is ready.`);
    const to = clock.frozen_time + Math.max(1, Math.min(days, 62)) * 86400;
    const r = await stripe("POST", `/test_helpers/test_clocks/${clockId}/advance`, { frozen_time: to });
    return { clock: clockId, status: r.status, frozen_time: to };
  }
  if (action === "status") {
    const clock = await stripe("GET", `/test_helpers/test_clocks/${clockId}`);
    const subs = await stripe("GET", "/subscriptions", { customer: c.id, status: "all", limit: 10 });
    return { clock: clockId, status: clock.status, frozen_time: clock.frozen_time, subscriptions: (subs.data ?? []).map((x: any) => ({ id: x.id, status: x.status, cancel_at: x.cancel_at, ended_at: x.ended_at })) };
  }
  throw new Error("Unknown action.");
}

// ---------------------------------------------------------------- discount codes

export async function validateDiscount(code: string | null | undefined, product = "certification") {
  if (!code) return null;
  const c = await first<{ code: string; percent_off: number | null; amount_off_pence: number | null; max_redemptions: number | null; redemptions: number; expires_at: number | null; active: number; product: string }>(
    "SELECT * FROM discount_codes WHERE code = ? COLLATE NOCASE",
    code.trim(),
  );
  if (!c || !c.active || (c.product !== product && c.product !== "all")) return null;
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

// ---------------------------------------------------------------- quotes (pure)

export interface EnrolmentQuote {
  product: Product;
  plan: PayPlan;
  /** Price before discount. */
  list: number;
  /** Total payable after any discount. */
  total: number;
  /** Payments in order; one entry for upfront. Sums exactly to total. */
  schedule: number[];
  includedMonths: number;
}

export function parseProduct(v: unknown): Product | null {
  return v === "certification" || v === "complete" ? v : null;
}
export function parsePayPlan(v: unknown): PayPlan | null {
  return v === "upfront" || v === "instalments" ? v : null;
}

/** Whether instalments are offered for a product under the current settings. */
export function instalmentsOffered(pricing: Settings["pricing"], product: Product) {
  return product === "complete" && pricing.completeInstalments > 1;
}

/** Price an enrolment. Pure: shared by the pricing page, checkout, mock checkout and tests. */
export function quoteEnrolment(pricing: Settings["pricing"], product: Product, plan: PayPlan, discount: { percent_off: number | null; amount_off_pence: number | null } | null = null): EnrolmentQuote {
  const list = product === "complete" ? pricing.completePence : pricing.certificationPence;
  const total = applyDiscount(list, discount);
  const effective: PayPlan = plan === "instalments" && instalmentsOffered(pricing, product) && total > 0 ? "instalments" : "upfront";
  return {
    product,
    plan: effective,
    list,
    total,
    schedule: effective === "instalments" ? instalmentSchedule(total, pricing.completeInstalments) : [total],
    includedMonths: product === "complete" ? pricing.completeIncludedMonths : 0,
  };
}

/** Due dates for a schedule starting at `start` (first payment at start, then monthly). */
export function scheduleDates(start: number, count: number): number[] {
  return Array.from({ length: count }, (_, i) => addMonths(start, i));
}

const PRODUCT_DESCRIPTIONS: Record<Product, string> = {
  certification: "Full access to the ALA Certified Legal Assistant programme, assessments and final certification examination.",
  complete: "The full ALA Certified Legal Assistant programme and final examination, plus the first year of active membership and Academy CPD access from the date you certify.",
};

/**
 * Stripe Checkout Session parameters (form-encoded keys). Pure so it can be unit-tested.
 * Upfront: mode=payment with one line item. Instalments: mode=subscription with a monthly
 * recurring price for the base instalment and, when the total does not divide evenly, a
 * one-time line item for the odd pence, which Stripe adds to the first invoice only, so
 * the payments add up exactly to the total.
 */
export function enrolmentCheckoutParams(o: {
  quote: EnrolmentQuote; currency: string; user: { id: string; email: string; stripe_customer_id: string | null };
  attemptId: string; discountCode: string | null; successUrl: string; cancelUrl: string;
}): Record<string, string | number> {
  const q = o.quote;
  const name = `${PRODUCT_NAMES[q.product]} — ALA Certified Legal Assistant programme`;
  const meta: Record<string, string | number> = {
    "metadata[kind]": "enrolment",
    "metadata[user_id]": o.user.id,
    "metadata[product]": q.product,
    "metadata[plan]": q.plan,
    "metadata[total]": q.total,
    "metadata[instalments]": q.schedule.length,
    "metadata[attempt_id]": o.attemptId,
    "metadata[discount_code]": o.discountCode ?? "",
  };
  const common: Record<string, string | number> = {
    ...(o.user.stripe_customer_id ? { customer: o.user.stripe_customer_id } : { customer_email: o.user.email }),
    client_reference_id: o.user.id,
    ...meta,
    success_url: o.successUrl,
    cancel_url: o.cancelUrl,
  };
  if (q.plan === "upfront") {
    return {
      mode: "payment",
      "line_items[0][quantity]": 1,
      "line_items[0][price_data][currency]": o.currency,
      "line_items[0][price_data][unit_amount]": q.total,
      "line_items[0][price_data][product_data][name]": name,
      "line_items[0][price_data][product_data][description]": PRODUCT_DESCRIPTIONS[q.product],
      ...(o.user.stripe_customer_id ? {} : { customer_creation: "always" }),
      ...common,
      "payment_intent_data[metadata][kind]": "enrolment",
      "payment_intent_data[metadata][user_id]": o.user.id,
      "payment_intent_data[metadata][product]": q.product,
    };
  }
  const n = q.schedule.length;
  const base = q.schedule[n - 1];
  const remainder = q.schedule[0] - base;
  return {
    mode: "subscription",
    "line_items[0][quantity]": 1,
    "line_items[0][price_data][currency]": o.currency,
    "line_items[0][price_data][unit_amount]": base,
    "line_items[0][price_data][recurring][interval]": "month",
    "line_items[0][price_data][recurring][interval_count]": 1,
    "line_items[0][price_data][product_data][name]": `${name} (${n} interest-free monthly instalments)`,
    ...(remainder > 0
      ? {
          "line_items[1][quantity]": 1,
          "line_items[1][price_data][currency]": o.currency,
          "line_items[1][price_data][unit_amount]": remainder,
          "line_items[1][price_data][product_data][name]": "First instalment rounding (so the instalments total exactly)",
        }
      : {}),
    ...common,
    "subscription_data[description]": `${PRODUCT_NAMES[q.product]}: ${n} monthly instalments totalling ${fmtMoney(q.total, o.currency)}. Ends automatically after the final instalment.`,
    "subscription_data[metadata][kind]": "instalments",
    "subscription_data[metadata][user_id]": o.user.id,
    "subscription_data[metadata][product]": q.product,
    "subscription_data[metadata][total]": q.total,
    "subscription_data[metadata][instalments]": n,
    "subscription_data[metadata][discount_code]": o.discountCode ?? "",
  };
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

async function recordCheckoutAttempt(o: { userId: string; product: string; plan: string; amount: number; visitor?: string | null }) {
  const id = newId("chk_");
  await run(
    "INSERT INTO checkout_attempts (id, user_id, product, payment_plan, amount_pence, provider, provider_ref, visitor, created_at) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)",
    id, o.userId, o.product, o.plan, o.amount, paymentsMode(), o.visitor ?? null, Date.now(),
  );
  await track("checkout_start", { userId: o.userId, visitor: o.visitor ?? undefined, props: { product: o.product, plan: o.plan, amount: o.amount } });
  return id;
}

export async function createEnrolmentCheckout(
  user: CheckoutUser,
  opts: { product?: Product; plan?: PayPlan; discountCode?: string | null; visitor?: string | null; claimHash?: string | null } | string | null = {},
): Promise<string> {
  const o = typeof opts === "string" || opts === null ? { discountCode: opts } : opts;
  const already = await first("SELECT 1 AS x FROM enrolments WHERE user_id = ? AND course_id = ? AND status = 'active'", user.id, COURSE_ID);
  if (already) throw new Error("You are already enrolled.");
  const s = await getSettings();
  const d = await validateDiscount(o.discountCode, o.product ?? "certification");
  const q = quoteEnrolment(s.pricing, o.product ?? "certification", o.plan ?? "upfront", d);
  const attemptId = await recordCheckoutAttempt({ userId: user.id, product: q.product, plan: q.plan, amount: q.total, visitor: o.visitor });
  if (o.claimHash) await run("UPDATE checkout_attempts SET claim_hash = ? WHERE id = ?", o.claimHash, attemptId);
  if (q.total === 0) {
    // A 100% discount needs no payment; fulfil directly. The code's use is claimed atomically first,
    // so concurrent requests cannot take it past its redemption limit.
    if (d) {
      const claim = await run("UPDATE discount_codes SET redemptions = redemptions + 1 WHERE code = ? AND (max_redemptions IS NULL OR redemptions < max_redemptions)", d.code);
      if (!claim.meta.changes) throw new Error("That discount code has been fully used.");
    }
    await fulfilEnrolment({ userId: user.id, amount: 0, total: 0, provider: "mock", providerRef: `free_${newId()}`, discountCode: d?.code ?? null, codeClaimed: !!d, product: q.product, plan: "upfront" });
    return "/learn?enrolled=1";
  }
  if (paymentsMode() === "mock") {
    const token = await mockToken({ kind: "enrolment", userId: user.id, amount: q.total, product: q.product, plan: q.plan, schedule: q.schedule, code: d?.code ?? null, attemptId });
    await run("UPDATE checkout_attempts SET provider_ref = ? WHERE id = ?", token.slice(-24), attemptId);
    return `/checkout/test?t=${encodeURIComponent(token)}`;
  }
  // Only one enrolment checkout can be paid: close any the learner left open.
  const open = await all<{ provider_ref: string }>(
    "SELECT provider_ref FROM checkout_attempts WHERE user_id = ? AND completed_at IS NULL AND product IN ('certification','complete') AND provider_ref LIKE 'cs_%' AND created_at > ?",
    user.id, Date.now() - DAY_MS,
  );
  for (const x of open) await stripe("POST", `/checkout/sessions/${x.provider_ref}/expire`).catch(() => null);
  const buyer = await currentStripeCustomer(user);
  const session = await stripe("POST", "/checkout/sessions", enrolmentCheckoutParams({
    quote: q, currency: s.pricing.currency, user: buyer, attemptId, discountCode: d?.code ?? null,
    successUrl: appUrl("/checkout/success?kind=enrolment&session_id={CHECKOUT_SESSION_ID}"),
    cancelUrl: appUrl(`/checkout/cancel?product=${q.product}&plan=${q.plan}`),
  }));
  await run("UPDATE checkout_attempts SET provider_ref = ? WHERE id = ?", session.id ?? null, attemptId);
  return session.url as string;
}

/**
 * Guest checkout: the browser that started a checkout holds a one-time token (httpOnly cookie) whose
 * hash is on the attempt. Once the enrolment is confirmed, that browser — and only that browser — is
 * signed in to the account checkout created, provided nobody has signed in to it and its address
 * has not been confirmed by someone else. The token is consumed on use and expires after 3 hours.
 */
export const CLAIM_COOKIE = "ala_checkout_claim";

/** Whether this browser's checkout claim belongs to the given account (development test checkout only). */
export async function claimMatchesUser(token: string | undefined, userId: string): Promise<boolean> {
  if (!token || token.length < 20 || token.length > 100) return false;
  return !!(await first("SELECT 1 AS x FROM checkout_attempts WHERE claim_hash = ? AND user_id = ? AND created_at > ?", await sha256Hex(token), userId, Date.now() - 3 * 3_600_000));
}

export async function claimCheckoutAccount(token: string | undefined): Promise<{ userId: string } | "pending" | null> {
  if (!token || token.length < 20 || token.length > 100) return null;
  const hash = await sha256Hex(token);
  const a = await first<{ id: string; user_id: string; created_at: number }>(
    "SELECT id, user_id, created_at FROM checkout_attempts WHERE claim_hash = ? ORDER BY created_at DESC LIMIT 1", hash);
  if (!a || a.created_at < Date.now() - 3 * 3_600_000) return null;
  const u = await first<{ created_via: string | null; last_login_at: number | null; email_verified_at: number | null; status: string; role: string }>(
    "SELECT created_via, last_login_at, email_verified_at, status, role FROM users WHERE id = ?", a.user_id);
  if (!u || u.status !== "active" || u.role !== "user" || u.created_via !== "checkout" || u.last_login_at || u.email_verified_at) return null;
  const enrolled = await first("SELECT 1 AS x FROM enrolments WHERE user_id = ? AND course_id = ? AND status = 'active'", a.user_id, COURSE_ID);
  if (!enrolled) return "pending";
  const used = await run("UPDATE checkout_attempts SET claim_hash = NULL WHERE id = ? AND claim_hash = ?", a.id, hash);
  return used.meta.changes ? { userId: a.user_id } : null;
}

/** The membership row that ALA Complete includes, if any. */
export async function includedMembership(userId: string) {
  return first<{ provider_sub_id: string; status: string; current_period_end: number | null; created_at: number }>(
    "SELECT provider_sub_id, status, current_period_end, created_at FROM subscriptions WHERE user_id = ? AND plan = 'included' ORDER BY created_at DESC LIMIT 1",
    userId,
  );
}

/** A paid membership that will continue after (or instead of) the included period. */
export async function continuingMembership(userId: string) {
  return first<{ provider_sub_id: string; plan: Plan; status: string; current_period_end: number | null; cancel_at_period_end: number }>(
    "SELECT provider_sub_id, plan, status, current_period_end, cancel_at_period_end FROM subscriptions WHERE user_id = ? AND plan != 'included' AND status IN ('active','trialing','past_due') ORDER BY updated_at DESC LIMIT 1",
    userId,
  );
}

export async function createMembershipCheckout(user: CheckoutUser, plan: Plan, visitor?: string | null): Promise<string> {
  const s = await getSettings();
  const st = await getMemberStatus(user.id);
  if (!st.certificate) throw new Error("Active Verification is available to ALA Certified Legal Assistants.");
  const inc = await includedMembership(user.id);
  const includedEnd = inc && inc.status === "active" && (inc.current_period_end ?? 0) > Date.now() ? inc.current_period_end! : null;
  if (await continuingMembership(user.id).then((c) => c && !c.cancel_at_period_end)) throw new Error("You already have an active membership.");
  if (!includedEnd && st.subscriptionActive && st.subscription?.status !== "canceled" && st.subscription?.plan !== "included") throw new Error("You already have an active membership.");
  const amount = plan === "annual" ? s.pricing.annualPence : s.pricing.monthlyPence;
  await recordCheckoutAttempt({ userId: user.id, product: "membership", plan, amount, visitor });
  if (paymentsMode() === "mock") return `/checkout/test?t=${encodeURIComponent(await mockToken({ kind: "subscription", userId: user.id, amount, plan, startAt: includedEnd }))}`;
  // Stripe needs a trial end at least 48 hours ahead; closer than that, membership simply starts now.
  const trialEnd = includedEnd && includedEnd > Date.now() + 2 * DAY_MS + 3_600_000 ? Math.floor(includedEnd / 1000) : undefined;
  user = await currentStripeCustomer(user);
  const session = await stripe("POST", "/checkout/sessions", {
    mode: "subscription",
    "line_items[0][quantity]": 1,
    "line_items[0][price_data][currency]": s.pricing.currency,
    "line_items[0][price_data][unit_amount]": amount,
    "line_items[0][price_data][recurring][interval]": plan === "annual" ? "year" : "month",
    "line_items[0][price_data][product_data][name]": `ALA Active membership (${plan})`,
    ...(user.stripe_customer_id ? { customer: user.stripe_customer_id } : { customer_email: user.email }),
    client_reference_id: user.id,
    allow_promotion_codes: true,
    "metadata[kind]": "subscription",
    "metadata[user_id]": user.id,
    "metadata[plan]": plan,
    "subscription_data[metadata][user_id]": user.id,
    "subscription_data[metadata][plan]": plan,
    ...(trialEnd ? { "subscription_data[trial_end]": trialEnd, "subscription_data[metadata][continues]": "included" } : {}),
    success_url: appUrl("/checkout/success?kind=subscription&session_id={CHECKOUT_SESSION_ID}"),
    cancel_url: appUrl("/membership/manage?cancelled=1"),
  });
  return session.url as string;
}

export async function billingPortalUrl(user: CheckoutUser): Promise<string> {
  if (paymentsMode() === "mock" || !user.stripe_customer_id) return "/membership/manage";
  user = await currentStripeCustomer(user);
  if (!user.stripe_customer_id) return "/membership/manage";
  const p = await stripe("POST", "/billing_portal/sessions", { customer: user.stripe_customer_id, return_url: appUrl("/membership/manage") });
  return p.url as string;
}

// ---------------------------------------------------------------- fulfilment (shared by Stripe webhooks and mock)

/** Test and sample fulfilments are not purchases and stay out of funnel analytics. */
const isSyntheticRef = (ref: string) => /^(dev[_-]|sample_)/.test(ref);

/**
 * A second enrolment payment from a learner who is already enrolled (for example two checkouts left
 * open and both paid). It is recorded, refunded in full and reported; the existing enrolment, its
 * terms and any commission are left alone.
 */
async function refundDuplicateEnrolment(o: { userId: string; amount: number; provider: string; providerRef: string; chargeRef?: string | null; instalmentSubId?: string | null }) {
  const s = await getSettings();
  const id = newId("pay_");
  await run(
    "INSERT OR IGNORE INTO payments (id, user_id, kind, amount_pence, currency, status, provider, provider_ref, charge_ref, created_at) VALUES (?, ?, 'duplicate', ?, ?, 'paid', ?, ?, ?, ?)",
    id, o.userId, o.amount, s.pricing.currency, o.provider, o.providerRef, o.chargeRef ?? null, Date.now(),
  );
  await cancelInstalmentSubscription(o.instalmentSubId ?? null, "duplicate enrolment");
  try {
    await refundOne({ id, provider: o.provider, provider_ref: o.providerRef, amount_pence: o.amount });
    await raiseAlert("duplicate-payment", "warning", `Duplicate enrolment payment of ${fmtMoney(o.amount, s.pricing.currency)} from an already enrolled learner was refunded automatically (${id}).`, { userId: o.userId, paymentId: id });
  } catch (e) {
    await raiseAlert("duplicate-payment", "critical", `Duplicate enrolment payment ${id} could not be refunded automatically: ${String(e).slice(0, 150)}. Refund it in Stripe.`, { userId: o.userId, paymentId: id });
  }
  await audit(o.userId, "payment.duplicate_refunded", id, { amount: o.amount, provider: o.provider });
}

export async function fulfilEnrolment(o: {
  userId: string; amount: number; provider: string; providerRef: string; chargeRef?: string | null; discountCode?: string | null; customerId?: string | null;
  product?: Product; plan?: PayPlan; total?: number; instalmentsTotal?: number; instalmentSubId?: string | null; codeClaimed?: boolean;
}) {
  const exists = await first("SELECT id FROM payments WHERE provider = ? AND provider_ref = ?", o.provider, o.providerRef);
  if (exists) return; // idempotent
  if (o.provider !== "licence" && !isSyntheticRef(o.providerRef) && o.amount > 0) {
    const active = await first<{ provider_ref: string }>("SELECT provider_ref FROM enrolments WHERE user_id = ? AND course_id = ? AND status = 'active'", o.userId, COURSE_ID);
    if (active && active.provider_ref !== o.providerRef) return refundDuplicateEnrolment(o);
  }
  const t = Date.now();
  const s = await getSettings();
  const product: Product = o.product ?? "certification";
  const plan: PayPlan = o.plan ?? "upfront";
  const total = o.total ?? o.amount;
  const nInst = plan === "instalments" ? Math.max(1, o.instalmentsTotal ?? s.pricing.completeInstalments) : 1;
  const included = product === "complete" ? s.pricing.completeIncludedMonths : 0;
  // An existing active enrolment keeps its product terms (e.g. a test aid re-running fulfilment).
  const keep = (col: string) => `${col} = CASE WHEN enrolments.status = 'active' THEN enrolments.${col} ELSE excluded.${col} END`;
  await batch([
    ["INSERT INTO payments (id, user_id, kind, amount_pence, currency, status, provider, provider_ref, charge_ref, created_at) VALUES (?, ?, 'enrolment', ?, ?, 'paid', ?, ?, ?, ?)",
      newId("pay_"), o.userId, o.amount, s.pricing.currency, o.provider, o.providerRef, o.chargeRef ?? null, t],
    [`INSERT INTO enrolments (id, user_id, course_id, status, source, amount_pence, currency, discount_code, provider_ref, created_at, updated_at,
        product, payment_plan, instalments_total, instalments_paid, instalment_sub_id, included_membership_months)
      VALUES (?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
      ON CONFLICT(user_id, course_id) DO UPDATE SET ${["product", "payment_plan", "instalments_total", "instalments_paid", "instalment_sub_id", "included_membership_months", "amount_pence", "provider_ref", "created_at"].map(keep).join(", ")},
        status = 'active', updated_at = excluded.updated_at`,
      newId("enr_"), o.userId, COURSE_ID, o.provider, total, s.pricing.currency, o.discountCode ?? null, o.providerRef, t, t,
      product, plan, nInst, o.instalmentSubId ?? null, included],
    ["UPDATE checkout_attempts SET completed_at = ? WHERE user_id = ? AND completed_at IS NULL AND product IN ('certification','complete')", t, o.userId],
    ...(o.discountCode && !o.codeClaimed ? [["UPDATE discount_codes SET redemptions = redemptions + 1 WHERE code = ?", o.discountCode] as [string, ...unknown[]]] : []),
    ...(o.customerId ? [["UPDATE users SET stripe_customer_id = ? WHERE id = ? AND stripe_customer_id IS NULL", o.customerId, o.userId] as [string, ...unknown[]]] : []),
  ]);
  // Affiliate/partner commission on the collected first payment (idempotent; ignores unreferred orders).
  await (await import("./commissions")).onPaymentRecorded(o.provider, o.providerRef, { kind: "enrolment", product, plan, discountCode: o.discountCode ?? null, orderKey: `enrolment:${COURSE_ID}` });
  const u = await first<{ email: string; name: string }>("SELECT email, name FROM users WHERE id = ?", o.userId);
  await audit(o.userId, "enrolment.created", o.userId, { amount: o.amount, total, provider: o.provider, product, plan });
  if (o.provider === "licence") await track("group_enrolment", { userId: o.userId, props: { product } });
  else if (!isSyntheticRef(o.providerRef)) await track("purchase", { userId: o.userId, props: { product, plan, amount: total, firstPayment: o.amount } });
  const money = (p: number) => fmtMoney(p, s.pricing.currency);
  let scheduleText = "";
  if (plan === "instalments") {
    const sched = instalmentSchedule(total, nInst);
    const dates = scheduleDates(t, nInst);
    scheduleText = sched.map((a, i) => `${money(a)} ${i === 0 ? "paid today" : `on ${fmtDate(dates[i])}`}`).join("; ");
  }
  if (u) await sendEmail("enrolment", u.email, {
    name: u.name, amount: money(o.amount), product: PRODUCT_NAMES[product], total: money(total), schedule: scheduleText, includedMonths: included || "",
  }, o.userId);
}

/**
 * Membership changed: let the CPD engine make sure the certification period exists and apply any
 * renewal or reinstatement that is now due (e.g. a lapsed holder with enough CPD rejoins).
 */
export async function initialiseVerification(userId: string) {
  const { ensurePeriod, maintainCertification } = await import("./cpd");
  await ensurePeriod(userId);
  await maintainCertification(userId);
  return getMemberStatus(userId);
}

// ---------------------------------------------------------------- included membership (ALA Complete)

/**
 * Start the membership included with ALA Complete. Called when the certificate is issued.
 * Creates a zero-amount 'included' subscription row that ends after the included months
 * (cancel_at_period_end = 1, so nothing renews). Idempotent: does nothing if already started
 * or if the enrolment does not include membership.
 */
export async function grantIncludedMembership(userId: string, at: number = Date.now()): Promise<number | null> {
  const e = await first<{ status: string; included_membership_months: number; included_membership_started_at: number | null }>(
    "SELECT status, included_membership_months, included_membership_started_at FROM enrolments WHERE user_id = ? AND course_id = ?",
    userId, COURSE_ID,
  );
  if (!e || e.status !== "active" || e.included_membership_months <= 0 || e.included_membership_started_at) return null;
  const end = addMonths(at, e.included_membership_months);
  const t = Date.now();
  const res = await batch([
    ["UPDATE enrolments SET included_membership_started_at = ?, updated_at = ? WHERE user_id = ? AND course_id = ? AND included_membership_started_at IS NULL", at, t, userId, COURSE_ID],
    [`INSERT INTO subscriptions (id, user_id, provider_sub_id, plan, status, current_period_end, cancel_at_period_end, amount_pence, created_at, updated_at)
      VALUES (?, ?, ?, 'included', 'active', ?, 1, 0, ?, ?)
      ON CONFLICT(provider_sub_id) DO UPDATE SET status = 'active', current_period_end = excluded.current_period_end, cancel_at_period_end = 1, updated_at = excluded.updated_at`,
      newId("sub_"), userId, `included_${userId}`, end, t, t],
  ]);
  if (!(res[0].meta.changes ?? 0)) return null;
  await initialiseVerification(userId);
  await audit(userId, "membership.included_started", userId, { months: e.included_membership_months, until: end });
  await track("included_membership_started", { userId, props: { months: e.included_membership_months } });
  await refreshProfileTier(userId);
  return end;
}

// ---------------------------------------------------------------- instalments

export interface InstalmentState {
  plan: PayPlan; product: Product; total: number; count: number; paid: number; schedule: number[]; dueDates: number[];
  subId: string | null; arrears: boolean; failedRefs: string[]; complete: boolean; nextDue: number | null; nextAmount: number | null;
}

export async function instalmentState(userId: string): Promise<InstalmentState | null> {
  const e = await first<{ status: string; product: Product; payment_plan: PayPlan; amount_pence: number; instalments_total: number; instalments_paid: number; instalment_sub_id: string | null; created_at: number }>(
    "SELECT status, product, payment_plan, amount_pence, instalments_total, instalments_paid, instalment_sub_id, created_at FROM enrolments WHERE user_id = ? AND course_id = ?",
    userId, COURSE_ID,
  );
  if (!e || e.status !== "active") return null;
  const count = Math.max(1, e.instalments_total);
  const schedule = instalmentSchedule(e.amount_pence, count);
  const dueDates = scheduleDates(e.created_at, count);
  const paid = Math.min(count, e.instalments_paid);
  const complete = e.payment_plan !== "instalments" || paid >= count;
  let failedRefs: string[] = [];
  let arrears = false;
  if (!complete) {
    failedRefs = (await all<{ provider_ref: string }>("SELECT provider_ref FROM payments WHERE user_id = ? AND kind = 'instalment' AND status = 'failed'", userId)).map((r) => r.provider_ref);
    const dueByNow = dueDates.filter((d) => d + ARREARS_GRACE_DAYS * DAY_MS < Date.now()).length;
    arrears = failedRefs.length > 0 || paid < dueByNow;
  }
  return {
    plan: e.payment_plan, product: e.product, total: e.amount_pence, count, paid, schedule, dueDates, subId: e.instalment_sub_id,
    arrears, failedRefs, complete, nextDue: complete ? null : dueDates[paid], nextAmount: complete ? null : schedule[paid],
  };
}

/** True while an instalment enrolment has a failed or overdue instalment. Learning continues; the exam and certificate wait. */
export async function instalmentArrears(userId: string): Promise<boolean> {
  return !!(await instalmentState(userId))?.arrears;
}

async function cancelInstalmentSubscription(subId: string | null, reason: string) {
  if (!subId || subId.startsWith("isub_mock_")) return;
  if (paymentsMode() === "mock" || !getEnv().STRIPE_SECRET_KEY) return;
  try {
    await stripe("DELETE", `/subscriptions/${subId}`, undefined, `cancel_${subId}`);
  } catch (e) {
    // Already cancelled is fine; anything else needs a human to check nothing further is charged.
    if (!/No such subscription|canceled/i.test(String(e))) await raiseAlert("instalments", "critical", `Could not cancel instalment subscription ${subId} (${reason}): ${String(e).slice(0, 150)}`);
  }
}

/** Issue a certificate that was withheld because instalments were in arrears, once they are up to date. */
async function releaseWithheldCertificate(userId: string) {
  const has = await first("SELECT 1 AS x FROM certificates WHERE user_id = ? AND course_id = ?", userId, COURSE_ID);
  if (has) return;
  const exam = await first<{ id: string; score: number }>("SELECT id, score FROM assessments WHERE user_id = ? AND kind = 'exam' AND passed = 1 ORDER BY submitted_at DESC LIMIT 1", userId);
  if (!exam) return;
  const { issueCertificate } = await import("./certification");
  await issueCertificate(userId, exam.id, exam.score).catch((e) => raiseAlert("certification", "warning", `Withheld certificate could not be issued for ${userId}: ${String(e).slice(0, 150)}`));
}

/** Record a paid instalment after the first. Idempotent on the provider reference (Stripe invoice id). */
export async function recordInstalmentPaid(o: { userId: string; amount: number; provider: string; providerRef: string; chargeRef?: string | null }) {
  const before = await instalmentState(o.userId);
  if (!before || before.plan !== "instalments") return false;
  const s = await getSettings();
  const r = await run(
    `INSERT INTO payments (id, user_id, kind, amount_pence, currency, status, provider, provider_ref, charge_ref, created_at) VALUES (?, ?, 'instalment', ?, ?, 'paid', ?, ?, ?, ?)
     ON CONFLICT(provider, provider_ref) DO UPDATE SET status = 'paid', amount_pence = excluded.amount_pence, charge_ref = COALESCE(excluded.charge_ref, payments.charge_ref), created_at = excluded.created_at
     WHERE payments.status = 'failed'`,
    newId("pay_"), o.userId, o.amount, s.pricing.currency, o.provider, o.providerRef, o.chargeRef ?? null, Date.now(),
  );
  if (!(r.meta.changes ?? 0)) return false; // already recorded
  await run("UPDATE enrolments SET instalments_paid = MIN(instalments_total, instalments_paid + 1), updated_at = ? WHERE user_id = ? AND course_id = ?", Date.now(), o.userId, COURSE_ID);
  // Commission accrues proportionately as each instalment is actually collected.
  const enr = await first<{ product: string | null }>("SELECT product FROM enrolments WHERE user_id = ? AND course_id = ?", o.userId, COURSE_ID);
  await (await import("./commissions")).onPaymentRecorded(o.provider, o.providerRef, { kind: "instalment", product: enr?.product ?? "complete", plan: "instalments", orderKey: `enrolment:${COURSE_ID}` });
  const after = (await instalmentState(o.userId))!;
  await track("instalment_paid", { userId: o.userId, props: { n: after.paid, of: after.count, amount: o.amount } });
  await audit(o.userId, "instalment.paid", o.providerRef, { n: after.paid, of: after.count, amount: o.amount });
  if (after.complete) {
    await cancelInstalmentSubscription(after.subId, "plan complete");
    await audit(o.userId, "instalment.plan_complete", after.subId, { total: after.total });
  }
  const u = await first<{ email: string; name: string }>("SELECT email, name FROM users WHERE id = ?", o.userId);
  const money = (p: number) => fmtMoney(p, s.pricing.currency);
  if (u) await sendEmail("instalment-receipt", u.email, {
    name: u.name, amount: money(o.amount), n: after.paid, of: after.count, total: money(after.total),
    remaining: money(after.schedule.slice(after.paid).reduce((a, b) => a + b, 0)), next: after.nextDue ? fmtDate(after.nextDue) : "", final: after.complete ? "yes" : "",
  }, o.userId);
  if (before.arrears && !after.arrears) await releaseWithheldCertificate(o.userId);
  return true;
}

/**
 * An instalment subscription ended before the plan was paid (cancelled in Stripe or the customer
 * portal). The outstanding instalment counts as failed, so the exam and certificate wait, and the
 * team is told. Plans we end ourselves (complete or refunded) are not affected.
 */
async function instalmentPlanEnded(subId: string, meta: InstalmentMeta) {
  const st = await instalmentState(meta.userId);
  if (!st || st.plan !== "instalments" || st.complete || st.subId !== subId) return;
  const s = await getSettings();
  await run(
    "INSERT OR IGNORE INTO payments (id, user_id, kind, amount_pence, currency, status, provider, provider_ref, created_at) VALUES (?, ?, 'instalment', ?, ?, 'failed', 'stripe', ?, ?)",
    newId("pay_"), meta.userId, st.nextAmount ?? 0, s.pricing.currency, `ended_${subId}`, Date.now(),
  );
  await raiseAlert("instalments", "warning", `Instalment plan ${subId} was cancelled after ${st.paid} of ${st.count} instalments. The exam and certificate are on hold; arrange the balance with the learner.`, { userId: meta.userId, subId });
  await audit(meta.userId, "instalment.plan_cancelled_early", subId, { paid: st.paid, of: st.count });
}

/** Record a failed instalment: the learner keeps learning, but the exam and certificate wait until it is paid. */
export async function recordInstalmentFailed(o: { userId: string; amount: number; provider: string; providerRef: string }) {
  const st = await instalmentState(o.userId);
  if (!st || st.plan !== "instalments" || st.complete) return false;
  const s = await getSettings();
  const r = await run(
    "INSERT OR IGNORE INTO payments (id, user_id, kind, amount_pence, currency, status, provider, provider_ref, created_at) VALUES (?, ?, 'instalment', ?, ?, 'failed', ?, ?, ?)",
    newId("pay_"), o.userId, o.amount, s.pricing.currency, o.provider, o.providerRef, Date.now(),
  );
  const fresh = (r.meta.changes ?? 0) > 0;
  await audit(o.userId, "instalment.failed", o.providerRef, { amount: o.amount });
  if (fresh) {
    await track("instalment_failed", { userId: o.userId, props: { n: st.paid + 1, of: st.count } });
    await raiseAlert("payment-failed", "info", `An instalment payment of ${fmtMoney(o.amount, s.pricing.currency)} failed (${o.providerRef}).`);
    const u = await first<{ email: string; name: string }>("SELECT email, name FROM users WHERE id = ?", o.userId);
    if (u) await sendEmail("instalment-failed", u.email, { name: u.name, amount: fmtMoney(o.amount, s.pricing.currency), n: st.paid + 1, of: st.count }, o.userId);
  }
  return true;
}

/** Test aid for mock mode: pay or fail the next instalment of a user's plan. */
export async function simulateNextInstalment(userId: string, outcome: "paid" | "failed") {
  const st = await instalmentState(userId);
  if (!st || st.plan !== "instalments") throw new Error("No instalment plan for this account.");
  if (st.complete) return { done: true, paid: st.paid, of: st.count };
  if (st.subId && !st.subId.startsWith("isub_mock_") && paymentsMode() === "stripe") throw new Error("This plan is collected by Stripe; use Stripe test clocks instead.");
  const ref = `mock_${st.subId ?? "isub"}_${st.paid + 1}`;
  const amount = st.schedule[st.paid];
  if (outcome === "paid") await recordInstalmentPaid({ userId, amount, provider: "mock", providerRef: ref });
  else await recordInstalmentFailed({ userId, amount, provider: "mock", providerRef: ref });
  const after = (await instalmentState(userId))!;
  return { done: after.complete, paid: after.paid, of: after.count, arrears: after.arrears };
}

// ---------------------------------------------------------------- membership subscriptions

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
    await track("subscribe", { userId: o.userId, props: { plan: o.plan, continuing: o.status === "trialing" } });
    if (u) await sendEmail("membership", u.email, {
      name: u.name, plan: o.plan, needsRevalidation: st.verificationValid ? "no" : "yes", validUntil: fmtDate(st.verificationValidUntil),
      startsOn: o.status === "trialing" && o.periodEnd ? fmtDate(o.periodEnd) : "",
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
  if (o.amount <= 0) return; // trial / zero invoices are not payments
  const prior = await first<{ n: number }>("SELECT COUNT(*) AS n FROM payments WHERE user_id = ? AND kind = 'subscription' AND status != 'failed' AND provider_ref != ?", o.userId, o.providerRef);
  await run(
    "INSERT OR IGNORE INTO payments (id, user_id, kind, plan, amount_pence, status, provider, provider_ref, charge_ref, created_at) VALUES (?, ?, 'subscription', ?, ?, 'paid', ?, ?, ?, ?)",
    newId("pay_"), o.userId, o.plan, o.amount, o.provider, o.providerRef, o.chargeRef ?? null, Date.now(),
  );
  // Membership commission only when configured (0% by default for both first payments and renewals).
  await (await import("./commissions")).onPaymentRecorded(o.provider, o.providerRef, { kind: (prior?.n ?? 0) > 0 ? "membership-renewal" : "membership-first", product: "membership", plan: o.plan, orderKey: `membership:${o.userId}` });
}

// ---------------------------------------------------------------- refunds

export async function applyRefund(o: { provider: string; providerRef?: string | null; chargeRef?: string | null; refundedPence: number; full: boolean }) {
  const p = await first<{ id: string; user_id: string; kind: string; amount_pence: number }>(
    "SELECT id, user_id, kind, amount_pence FROM payments WHERE provider = ? AND (provider_ref = ? OR charge_ref = ?)",
    o.provider, o.providerRef ?? "", o.chargeRef ?? "",
  );
  if (!p) return false;
  const full = o.full || o.refundedPence >= p.amount_pence;
  const status = full ? "refunded" : "partially_refunded";
  // Only a real change counts: an admin refund is applied at once and again when Stripe's
  // charge.refunded arrives, and the customer must get one confirmation, not two.
  const changed = await run("UPDATE payments SET refunded_pence = ?, status = ? WHERE id = ? AND (refunded_pence != ? OR status != ?)", o.refundedPence, status, p.id, o.refundedPence, status);
  if (!changed.meta.changes) return true;
  await (await import("./commissions")).onPaymentRefunded(p.id);
  // A refunded instalment enrolment must not go on collecting instalments.
  if (full && p.kind === "enrolment") await revokeEnrolment(p.user_id);
  await audit(null, "payment.refunded", p.id, { full, refundedPence: o.refundedPence });
  try {
    const u = await first<{ email: string; name: string; status: string }>("SELECT email, name, status FROM users WHERE id = ?", p.user_id);
    if (u && u.status !== "deleted") {
      const cur = (await first<{ currency: string }>("SELECT currency FROM payments WHERE id = ?", p.id))?.currency ?? "gbp";
      await sendEmail("payment-refunded", u.email, {
        name: u.name, amount: fmtMoney(o.refundedPence, cur), full: full ? "yes" : "no",
        what: p.kind === "subscription" ? "membership" : p.kind === "instalment" ? "instalment" : "enrolment",
      }, p.user_id);
    }
  } catch (e) { console.error("refund email failed", e); }
  return true;
}

async function refundOne(p: { id: string; provider: string; provider_ref: string; amount_pence: number; refunded_pence?: number }) {
  if (p.provider === "stripe") {
    const params: Record<string, string> = p.provider_ref.startsWith("pi_") ? { payment_intent: p.provider_ref } : {};
    if (!params.payment_intent) {
      const inv = await stripe("GET", `/invoices/${p.provider_ref}`);
      let pi = idOf(inv.payment_intent);
      if (!pi && !inv.charge) {
        // Newer API versions list an invoice's payments separately.
        const ip = await stripe("GET", "/invoice_payments", { invoice: p.provider_ref }).catch(() => null);
        pi = idOf(ip?.data?.find((x: any) => x.status === "paid")?.payment?.payment_intent);
      }
      if (pi) params.payment_intent = pi;
      else if (inv.charge) params.charge = idOf(inv.charge)!;
    }
    const remaining = p.amount_pence - (p.refunded_pence ?? 0);
    if (remaining < p.amount_pence) (params as Record<string, string>).amount = String(remaining);
    await stripe("POST", "/refunds", params, `refund_${p.id}`);
    // The charge.refunded webhook applies the change; apply now too (idempotent).
  }
  await applyRefund({ provider: p.provider, providerRef: p.provider_ref, refundedPence: p.amount_pence, full: true });
}

export async function refundPayment(paymentId: string, actorId: string) {
  const p = await first<{ id: string; user_id: string; provider: string; provider_ref: string; amount_pence: number; refunded_pence: number; status: string; kind: string }>("SELECT * FROM payments WHERE id = ?", paymentId);
  if (!p || p.status === "refunded" || p.status === "failed") throw new Error("Payment not refundable");
  const st = ["enrolment", "instalment"].includes(p.kind) ? await instalmentState(p.user_id) : null;
  if (st && st.plan === "instalments") {
    // Refunding an instalment enrolment refunds every instalment paid and stops the plan.
    await cancelInstalmentSubscription(st.subId, "refund");
    const paid = await all<typeof p>("SELECT * FROM payments WHERE user_id = ? AND kind IN ('enrolment','instalment') AND status IN ('paid','partially_refunded') ORDER BY kind = 'enrolment', created_at", p.user_id);
    for (const x of paid) await refundOne(x);
    await audit(actorId, "admin.refund", paymentId, { instalmentPlan: true, payments: paid.map((x) => x.id) });
    return;
  }
  await refundOne(p);
  await audit(actorId, "admin.refund", paymentId);
}

export async function cancelSubscription(userId: string, atPeriodEnd = true) {
  const sub = await first<{ provider_sub_id: string; plan: Plan; current_period_end: number | null; amount_pence: number; status: string }>(
    "SELECT * FROM subscriptions WHERE user_id = ? AND plan != 'included' ORDER BY CASE WHEN status IN ('active','trialing','past_due') THEN 0 ELSE 1 END, updated_at DESC LIMIT 1",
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
    await track("checkout_failed", { userId: p.userId, props: { product: p.product ?? p.plan } });
    return { kind: p.kind as string, ok: false };
  }
  const ref = `mock_${p.n}`;
  if (p.kind === "enrolment") {
    const plan: PayPlan = p.plan === "instalments" ? "instalments" : "upfront";
    const schedule: number[] = Array.isArray(p.schedule) && p.schedule.length ? p.schedule : [p.amount];
    await fulfilEnrolment({
      userId: p.userId, amount: schedule[0], total: p.amount, provider: "mock", providerRef: ref, discountCode: p.code,
      product: parseProduct(p.product) ?? "certification", plan, instalmentsTotal: schedule.length, instalmentSubId: plan === "instalments" ? `isub_mock_${p.n}` : null,
    });
  } else if (p.startAt && p.startAt > Date.now()) {
    // Continuing membership after the included period: no charge until it starts (as a Stripe trial).
    await upsertSubscription({ userId: p.userId, providerSubId: `sub_mock_${p.n}`, plan: p.plan, status: "trialing", periodEnd: p.startAt, cancelAtPeriodEnd: false, amount: p.amount });
    await run("UPDATE checkout_attempts SET completed_at = ? WHERE user_id = ? AND completed_at IS NULL AND product = 'membership'", Date.now(), p.userId);
  } else {
    const periodEnd = addMonths(Date.now(), p.plan === "annual" ? 12 : 1);
    await recordSubscriptionPayment({ userId: p.userId, plan: p.plan, amount: p.amount, provider: "mock", providerRef: ref });
    await upsertSubscription({ userId: p.userId, providerSubId: `sub_mock_${p.n}`, plan: p.plan, status: "active", periodEnd, cancelAtPeriodEnd: false, amount: p.amount });
    await run("UPDATE checkout_attempts SET completed_at = ? WHERE user_id = ? AND completed_at IS NULL AND product = 'membership'", Date.now(), p.userId);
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

interface InstalmentMeta { userId: string; product: Product; total: number; instalments: number; discountCode?: string | null }
function instalmentMeta(meta: any): InstalmentMeta | null {
  if (meta?.kind !== "instalments" || !meta.user_id) return null;
  return { userId: meta.user_id, product: parseProduct(meta.product) ?? "complete", total: Number(meta.total) || 0, instalments: Number(meta.instalments) || 1, discountCode: meta.discount_code || null };
}

/** Sync a membership subscription. Instalment subscriptions are not memberships: their metadata is returned instead. */
async function syncStripeSubscription(subId: string, fallbackUserId?: string): Promise<{ userId: string; plan: Plan } | { instalment: InstalmentMeta }> {
  const sub = await stripe("GET", `/subscriptions/${subId}`);
  const inst = instalmentMeta(sub.metadata);
  if (inst) return { instalment: inst };
  const userId = sub.metadata?.user_id || fallbackUserId;
  if (!userId) throw new Error(`Subscription ${subId} has no user`);
  const plan: Plan = sub.metadata?.plan === "annual" || sub.items?.data?.[0]?.price?.recurring?.interval === "year" ? "annual" : "monthly";
  await upsertSubscription({
    userId, providerSubId: sub.id, plan, status: sub.status, periodEnd: subPeriodEnd(sub), cancelAtPeriodEnd: !!sub.cancel_at_period_end,
    amount: sub.items?.data?.[0]?.price?.unit_amount ?? 0, customerId: typeof sub.customer === "string" ? sub.customer : sub.customer?.id,
  });
  return { userId, plan };
}

/** Is this invoice for an instalment plan? Checks local state, then invoice metadata, then the subscription itself. */
async function invoiceInstalment(subId: string, invoice: any): Promise<InstalmentMeta | null> {
  const local = await first<{ user_id: string; product: Product; amount_pence: number; instalments_total: number }>(
    "SELECT user_id, product, amount_pence, instalments_total FROM enrolments WHERE instalment_sub_id = ?", subId,
  );
  if (local) return { userId: local.user_id, product: local.product, total: local.amount_pence, instalments: local.instalments_total };
  const meta = invoice.subscription_details?.metadata ?? invoice.parent?.subscription_details?.metadata;
  if (meta) return instalmentMeta(meta);
  const r = await syncStripeSubscription(subId);
  return "instalment" in r ? r.instalment : null;
}

const idOf = (x: any): string | null => (typeof x === "string" ? x : x?.id ?? null);

/**
 * The payment row a Stripe charge or dispute belongs to. Instalment payments are stored under their
 * invoice id, so when the payment intent or charge does not match, the invoice is looked up
 * (charge.invoice on older API versions, the invoice payments list on newer ones).
 */
async function stripePaymentFor(o: { payment_intent?: any; charge?: any; id?: string; invoice?: any }) {
  const pi = idOf(o.payment_intent) ?? "";
  const ch = (typeof o.charge !== "undefined" ? idOf(o.charge) : o.id) ?? "";
  const q = "SELECT id, user_id, kind, amount_pence, provider_ref FROM payments WHERE provider = 'stripe' AND (provider_ref = ? OR charge_ref = ?)";
  type Row = { id: string; user_id: string; kind: string; amount_pence: number; provider_ref: string };
  const hit = await first<Row>(q, pi, ch || "-");
  if (hit) return hit;
  let inv = idOf(o.invoice);
  if (!inv && pi && getEnv().STRIPE_SECRET_KEY) {
    const ip = await stripe("GET", "/invoice_payments", { "payment[type]": "payment_intent", "payment[payment_intent]": pi }).catch(() => null);
    inv = idOf(ip?.data?.[0]?.invoice);
  }
  return inv ? first<Row>(q, inv, "-") : null;
}

/** Stop an enrolment after a full refund or a lost chargeback, and any instalments still to be collected. */
async function revokeEnrolment(userId: string) {
  const st = await instalmentState(userId);
  await run("UPDATE enrolments SET status = 'refunded', updated_at = ? WHERE user_id = ? AND course_id = ?", Date.now(), userId, COURSE_ID);
  if (st && st.plan === "instalments" && !st.complete) await cancelInstalmentSubscription(st.subId, "enrolment refunded");
}

export async function handleStripeEvent(event: any): Promise<"processed" | "ignored" | "duplicate"> {
  const seen = await first<{ status: string; received_at: number }>("SELECT status, received_at FROM payment_events WHERE id = ?", event.id);
  // An event left "processing" (the Worker stopped mid-way) is retried after 5 minutes; fulfilment is idempotent.
  const stuck = seen?.status === "processing" && seen.received_at < Date.now() - 5 * 60_000;
  if (seen && seen.status !== "failed" && !stuck) return "duplicate";
  await run("INSERT OR REPLACE INTO payment_events (id, type, received_at, status) VALUES (?, ?, ?, 'processing')", event.id, event.type, Date.now());
  let result: "processed" | "ignored" = "processed";
  try {
    const o = event.data.object;
    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded": {
        const m = o.metadata ?? {};
        if (o.mode === "payment" && m.kind === "enrolment" && o.payment_status === "paid") {
          await fulfilEnrolment({
            userId: m.user_id, amount: o.amount_total, total: o.amount_total, provider: "stripe", providerRef: o.payment_intent, discountCode: m.discount_code || null,
            customerId: idOf(o.customer), product: parseProduct(m.product) ?? "certification", plan: "upfront",
          });
        } else if (o.mode === "subscription" && m.kind === "enrolment" && o.subscription) {
          // First instalment. Keyed on the invoice id so invoice.paid for the same invoice is a no-op.
          const inv = idOf(o.invoice);
          if (!inv) throw new Error("Instalment checkout without an invoice");
          await fulfilEnrolment({
            userId: m.user_id, amount: o.amount_total, total: Number(m.total) || o.amount_total, provider: "stripe", providerRef: inv, discountCode: m.discount_code || null,
            customerId: idOf(o.customer), product: parseProduct(m.product) ?? "complete", plan: "instalments", instalmentsTotal: Number(m.instalments) || undefined, instalmentSubId: idOf(o.subscription),
          });
        } else if (o.mode === "subscription" && o.subscription) {
          await syncStripeSubscription(idOf(o.subscription)!, m.user_id);
          if (m.user_id) await run("UPDATE checkout_attempts SET completed_at = ? WHERE user_id = ? AND completed_at IS NULL AND product = 'membership'", Date.now(), m.user_id);
        } else result = "ignored";
        break;
      }
      case "invoice.paid": {
        const subId = idOf(o.subscription ?? o.parent?.subscription_details?.subscription);
        if (!subId) { result = "ignored"; break; }
        const inst = await invoiceInstalment(subId, o);
        if (inst) {
          if (o.billing_reason === "subscription_create") {
            await fulfilEnrolment({
              userId: inst.userId, amount: o.amount_paid, total: inst.total || o.amount_paid, provider: "stripe", providerRef: o.id, product: inst.product,
              discountCode: inst.discountCode ?? null, plan: "instalments", instalmentsTotal: inst.instalments, instalmentSubId: subId, customerId: idOf(o.customer),
            });
          } else {
            await recordInstalmentPaid({ userId: inst.userId, amount: o.amount_paid, provider: "stripe", providerRef: o.id, chargeRef: idOf(o.charge) });
          }
          break;
        }
        const r = await syncStripeSubscription(subId);
        if ("instalment" in r) break;
        await recordSubscriptionPayment({ userId: r.userId, plan: r.plan, amount: o.amount_paid, provider: "stripe", providerRef: o.id, chargeRef: idOf(o.charge) });
        break;
      }
      case "invoice.payment_failed": {
        const subId = idOf(o.subscription ?? o.parent?.subscription_details?.subscription);
        const inst = subId ? await invoiceInstalment(subId, o) : null;
        if (inst) {
          if (o.billing_reason !== "subscription_create") await recordInstalmentFailed({ userId: inst.userId, amount: o.amount_due, provider: "stripe", providerRef: o.id });
          break;
        }
        if (subId) await syncStripeSubscription(subId);
        await raiseAlert("payment-failed", "info", `Subscription payment failed (${o.customer_email ?? o.customer}).`);
        break;
      }
      case "customer.subscription.created":
      case "customer.subscription.updated":
      case "customer.subscription.deleted":
        if (instalmentMeta(o.metadata)) {
          // Instalment plans are tracked through their invoices, except a plan stopped before it is paid.
          if (event.type === "customer.subscription.deleted") await instalmentPlanEnded(o.id, instalmentMeta(o.metadata)!);
          break;
        }
        await syncStripeSubscription(o.id);
        break;
      case "charge.refunded": {
        const pay = await stripePaymentFor(o);
        if (!pay) { result = "ignored"; break; }
        await applyRefund({ provider: "stripe", providerRef: pay.provider_ref, refundedPence: o.amount_refunded, full: o.refunded });
        break;
      }
      case "charge.dispute.created": {
        const disputed = await stripePaymentFor(o);
        if (disputed) {
          await run("UPDATE payments SET status = 'disputed' WHERE id = ?", disputed.id);
          await (await import("./commissions")).holdForDispute(disputed.id);
        }
        await raiseAlert("payment-dispute", "critical", `Payment dispute opened for ${fmtMoney(o.amount)} (${o.reason}). Respond in the Stripe dashboard before the deadline.`, { charge: o.charge });
        break;
      }
      case "charge.dispute.closed": {
        const pay = await stripePaymentFor(o);
        if (!pay) { result = "ignored"; break; }
        const won = o.status === "won";
        await run("UPDATE payments SET status = ? WHERE id = ? AND status = 'disputed'", won ? "paid" : "refunded", pay.id);
        await (await import("./commissions")).resolveDispute(pay.id, won);
        // A lost chargeback on course fees ends the enrolment, as a full refund would.
        if (!won && ["enrolment", "instalment"].includes(pay.kind)) await revokeEnrolment(pay.user_id);
        await audit(null, "payment.dispute_closed", pay.id, { status: o.status });
        break;
      }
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

/** Daily reconciliation: re-sync any subscription whose local state may be stale; stop finished instalment plans. */
export async function reconcileSubscriptions() {
  if (paymentsMode() === "mock" || !getEnv().STRIPE_SECRET_KEY) return 0;
  const rows = await all<{ provider_sub_id: string }>(
    "SELECT provider_sub_id FROM subscriptions WHERE provider_sub_id LIKE 'sub_%' AND provider_sub_id NOT LIKE 'sub_mock_%' AND status IN ('active','trialing','past_due') AND (current_period_end IS NULL OR current_period_end < ?) ORDER BY updated_at LIMIT 50",
    Date.now() + 86_400_000,
  );
  for (const r of rows) {
    try { await syncStripeSubscription(r.provider_sub_id); } catch (e) { await raiseAlert("reconcile", "warning", `Could not reconcile ${r.provider_sub_id}: ${String(e).slice(0, 150)}`); }
  }
  // Safety net: a fully paid (or refunded) instalment plan must not keep a live Stripe subscription.
  const done = await all<{ instalment_sub_id: string }>(
    "SELECT instalment_sub_id FROM enrolments WHERE payment_plan = 'instalments' AND instalment_sub_id LIKE 'sub_%' AND (instalments_paid >= instalments_total OR status != 'active') AND updated_at > ? LIMIT 50",
    Date.now() - 45 * DAY_MS,
  );
  for (const d of done) {
    try {
      const sub = await stripe("GET", `/subscriptions/${d.instalment_sub_id}`);
      if (sub.status !== "canceled") await cancelInstalmentSubscription(d.instalment_sub_id, "reconcile");
    } catch { /* reported by cancelInstalmentSubscription when it matters */ }
  }
  return rows.length;
}
