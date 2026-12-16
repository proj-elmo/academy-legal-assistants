import type { APIRoute } from "astro";
import { apiAdmin, readBody } from "~/lib/web/http";
import { backTo } from "~/lib/server/admin";
import { refundPayment, reconcileSubscriptions, paymentsMode } from "~/lib/server/payments";
import { audit, clean } from "~/lib/server/security";

/** Refund a payment (full) or run subscription reconciliation. */
export const POST: APIRoute = async (ctx) => {
  const me = apiAdmin(ctx);
  if (me instanceof Response) return me;
  const b = await readBody(ctx.request);
  try {
    if (b.action === "refund") {
      const id = clean(b.payment_id, 64);
      await refundPayment(id, me.id); // records audit 'admin.refund'
      await audit(me.id, "admin.refund_request", id, { via: "admin/payments" }, ctx.request);
      return backTo(ctx, b, "Refund issued. The payment and any enrolment have been updated.", "ok", "/admin/payments");
    }
    if (b.action === "reconcile") {
      const n = await reconcileSubscriptions();
      await audit(me.id, "admin.reconcile", null, { checked: n, mode: paymentsMode() }, ctx.request);
      return backTo(ctx, b, paymentsMode() === "mock" ? "Mock payments mode: nothing to reconcile with Stripe." : `Reconciliation complete: ${n} subscription(s) checked.`, "ok", "/admin/payments");
    }
    return backTo(ctx, b, "Unknown action.", "bad", "/admin/payments");
  } catch (e) {
    return backTo(ctx, b, `Failed: ${e instanceof Error ? e.message : String(e)}`.slice(0, 280), "bad", "/admin/payments");
  }
};
