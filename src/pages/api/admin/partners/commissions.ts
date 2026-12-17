import type { APIRoute } from "astro";
import { apiAdmin, readBody } from "~/lib/web/http";
import { audit } from "~/lib/server/security";
import { backTo, Invalid, str, asList } from "~/lib/server/admin";
import { approveDue, setCommissionStatus } from "~/lib/server/commissions";
import type { CommissionStatus } from "~/lib/engine/commission";

const ACTIONS: Record<string, CommissionStatus> = { approve: "approved", hold: "disputed", reverse: "reversed", pending: "pending" };

/** Commission review: approve, hold (disputed), reverse or return to pending, always with a reason. */
export const POST: APIRoute = async (ctx) => {
  const me = apiAdmin(ctx);
  if (me instanceof Response) return me;
  const b = await readBody(ctx.request);
  const back = "/admin/partners/commissions";
  try {
    if (b.action === "approve-due") {
      const r = await approveDue();
      await audit(me.id, "commission.approve_due_run", null, r, ctx.request);
      return backTo(ctx, b, `Holding-period check run: ${r.approved} commission${r.approved === 1 ? "" : "s"} were due; eligible ones are now approved (${r.partners} partner${r.partners === 1 ? "" : "s"} emailed). Refunded or disputed payments, inactive partners and partners with critical flags were skipped.`, "ok", back);
    }
    const to = ACTIONS[String(b.action)];
    if (!to) throw new Invalid("Choose an action.");
    const note = str(b.note, "Reason", 300);
    if (note.length < 3) throw new Invalid("Give a reason; it is recorded in the commission history.");
    const ids = asList(b.id).filter(Boolean).slice(0, 200);
    if (!ids.length) throw new Invalid("No commission selected.");
    let ok = 0;
    const errors: string[] = [];
    for (const id of ids) {
      try { await setCommissionStatus(id, to, me.id, note); ok++; } catch (e) { errors.push(e instanceof Error ? e.message : String(e)); }
    }
    if (!ok) throw new Invalid(errors[0] ?? "Nothing changed.");
    return backTo(ctx, b, `${ok} commission${ok === 1 ? "" : "s"} moved to ${to}.${errors.length ? ` ${errors.length} skipped: ${errors[0]}` : ""}`, errors.length ? "info" : "ok", back);
  } catch (e) {
    return backTo(ctx, b, e instanceof Error ? e.message : "Failed.", "bad", back);
  }
};
