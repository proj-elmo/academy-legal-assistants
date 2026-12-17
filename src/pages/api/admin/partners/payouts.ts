import type { APIRoute } from "astro";
import { apiAdmin, readBody } from "~/lib/web/http";
import { all, first, run } from "~/lib/server/db";
import { audit } from "~/lib/server/security";
import { backTo, Invalid, str } from "~/lib/server/admin";
import { toCsv, pounds } from "~/lib/server/admin-csv";
import { approveBatch, cancelBatch, markPayoutPaid, preparePayoutBatch } from "~/lib/server/commissions";
import { payeeName, payoutDetails } from "~/lib/server/admin-partners";
import { fmtMoney } from "~/lib/server/time";

/**
 * Payout batches. Payouts are manual bank transfers made outside the platform: this route prepares,
 * approves, exports and records them. Nothing here moves money and Stripe Connect is not enabled.
 */
export const POST: APIRoute = async (ctx) => {
  const me = apiAdmin(ctx);
  if (me instanceof Response) return me;
  const b = await readBody(ctx.request);
  const back = "/admin/partners/payouts";
  try {
    switch (b.action) {
      case "prepare": {
        const r = await preparePayoutBatch(me.id);
        if (!r) return backTo(ctx, b, "No partner is due a payout: none has an approved balance at or above their threshold with payout details on file and an active account.", "info", back);
        return backTo(ctx, b, `Draft batch prepared: ${r.count} payout${r.count === 1 ? "" : "s"} totalling ${fmtMoney(r.total)}. Review, then approve it.`, "ok", back);
      }
      case "approve": {
        const batch = await first<{ id: string; status: string }>("SELECT id, status FROM payout_batches WHERE id = ?", String(b.batch ?? ""));
        if (!batch || batch.status !== "draft") throw new Invalid("Only a draft batch can be approved.");
        await approveBatch(batch.id, me.id);
        return backTo(ctx, b, "Batch approved. Export it for bank transfer, then mark each payout paid with its bank reference.", "ok", back);
      }
      case "cancel": {
        const batch = await first<{ id: string; status: string }>("SELECT id, status FROM payout_batches WHERE id = ?", String(b.batch ?? ""));
        if (!batch || !["draft", "approved", "exported"].includes(batch.status)) throw new Invalid("This batch cannot be cancelled.");
        const reason = str(b.reason, "Reason", 300);
        if (reason.length < 5) throw new Invalid("Give a reason for cancelling the batch.");
        await cancelBatch(batch.id, me.id);
        await audit(me.id, "payout.batch_cancel_reason", batch.id, { reason }, ctx.request);
        return backTo(ctx, b, "Batch cancelled. Its unpaid commissions return to approved for the next batch.", "ok", back);
      }
      case "export": {
        const batch = await first<{ id: string; status: string; period: string }>("SELECT id, status, period FROM payout_batches WHERE id = ?", String(b.batch ?? ""));
        if (!batch || !["approved", "exported", "paid"].includes(batch.status)) throw new Invalid("Approve the batch before exporting it.");
        const rows = await all<{ id: string; partner_id: string; amount_pence: number; period: string; status: string; method: string | null; name: string; kind: string; payout_details_json: string | null }>(
          "SELECT po.*, p.name, p.kind, p.payout_details_json FROM payouts po JOIN partners p ON p.id = po.partner_id WHERE po.batch_id = ? AND po.status != 'cancelled' ORDER BY p.name",
          batch.id,
        );
        const keys = [...new Set(rows.flatMap((r) => Object.keys(payoutDetails(r.payout_details_json))))].filter((k) => !/^(name|holder|accountName|account_name|payeeName|payee|updatedAt)$/.test(k)).sort();
        const csv = toCsv(
          ["payout_id", "partner_id", "payee_name", "partner", "kind", "amount_gbp", "currency", "period", "payment_reference", "method", ...keys.map((k) => `details_${k}`), "status"],
          rows.map((r) => {
            const d = payoutDetails(r.payout_details_json);
            return [r.id, r.partner_id, payeeName(d, r.name), r.name, r.kind, pounds(r.amount_pence), "GBP", r.period, `ALA ${r.period} ${r.id.slice(-8).toUpperCase()}`, r.method ?? "manual-bank", ...keys.map((k) => d[k] ?? ""), r.status];
          }),
        );
        if (batch.status === "approved") {
          const t = Date.now();
          await run("UPDATE payout_batches SET status = 'exported', exported_at = ? WHERE id = ?", t, batch.id);
          await run("UPDATE payouts SET status = 'exported' WHERE batch_id = ? AND status = 'approved'", batch.id);
        }
        await audit(me.id, "payout.batch_exported", batch.id, { rows: rows.length }, ctx.request);
        return new Response("\uFEFF" + csv, {
          headers: {
            "content-type": "text/csv; charset=utf-8",
            "content-disposition": `attachment; filename="ala-payouts-${batch.period}-${batch.id.slice(-6)}.csv"`,
            "cache-control": "no-store",
            "x-content-type-options": "nosniff",
          },
        });
      }
      case "paid": {
        const reference = str(b.reference, "Bank reference", 80, true);
        if (reference.length < 3) throw new Invalid("Enter the bank transfer reference.");
        await markPayoutPaid(String(b.payout ?? ""), reference, me.id);
        return backTo(ctx, b, "Payout marked paid. The partner has been emailed.", "ok", back);
      }
      default:
        throw new Invalid("Unknown action.");
    }
  } catch (e) {
    return backTo(ctx, b, e instanceof Error ? e.message : "Failed.", "bad", back);
  }
};
