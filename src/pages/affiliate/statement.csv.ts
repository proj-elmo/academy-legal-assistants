import type { APIRoute } from "astro";
import { affiliateFor, getPartner, type PartnerRow } from "~/lib/server/partners";
import { statement } from "~/lib/server/commissions";
import { pounds, toCsv } from "~/lib/server/admin-csv";
import { londonDay } from "~/lib/server/time";
import { entryLabel, productLabel, statusLabel } from "~/components/affiliate/labels";
import { statementPeriod } from "~/components/affiliate/period";

/**
 * The signed-in affiliate's commission statement as CSV (?month=YYYY-MM or ?from=&to=, else all time).
 * Ledger rows only: no learner identity. Administrators may download any affiliate's with ?p=<id>.
 */
export const GET: APIRoute = async ({ locals, url }) => {
  const u = locals.user;
  if (!u) return new Response("Please sign in", { status: 401 });
  const pid = url.searchParams.get("p");
  const partner: PartnerRow | null = pid && u.role === "admin" ? await getPartner(pid) : await affiliateFor(u.id);
  if (!partner || partner.kind !== "affiliate") return new Response("Not found", { status: 404 });
  const per = statementPeriod(url.searchParams);
  const rows = await statement(partner.id, per.from, per.to);
  const csv = toCsv(
    ["date", "entry_id", "entry", "product", "campaign", "payment_gbp", "net_ex_vat_gbp", "rate_percent", "commission_gbp", "status", "approval_due", "payout_id", "note"],
    rows.map((r) => [
      londonDay(r.occurred_at), r.id, entryLabel(r.entry_type), productLabel(r.product), r.campaign ?? "", pounds(r.gross_pence), pounds(r.net_pence),
      r.rate_bps ? r.rate_bps / 100 : "", pounds(r.amount_pence), statusLabel(r.status), r.status === "pending" ? londonDay(r.eligible_at) : "", r.payout_id ?? "", r.note ?? "",
    ]),
  );
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="ala-affiliate-statement-${partner.code}-${per.key}.csv"`,
      "cache-control": "no-store",
      "x-robots-tag": "noindex",
    },
  });
};
