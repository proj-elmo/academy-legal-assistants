import type { APIRoute } from "astro";
import { can, getPartner, roleIn } from "~/lib/server/partners";
import { statement } from "~/lib/server/commissions";

/** CSV commission statement for an organisation (no learner identity). Permission: 'commission'. */
export const GET: APIRoute = async ({ params, locals, url }) => {
  const u = locals.user;
  if (!u) return new Response(null, { status: 302, headers: { Location: `/login?next=${encodeURIComponent(url.pathname)}` } });
  const id = String(params.id ?? "");
  const org = /^org_[\w-]{4,40}$/.test(id) ? await getPartner(id) : null;
  const role = org && org.kind === "organisation" ? await roleIn(org.id, u) : null;
  if (!org || !role) return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
  if (!can(role, "commission")) return new Response("Forbidden", { status: 403, headers: { "cache-control": "no-store" } });
  const rows = await statement(org.id);
  // Neutralise spreadsheet formulas in text cells and quote everything that needs it.
  const cell = (v: unknown) => {
    let s = v === null || v === undefined ? "" : String(v);
    if (/^[=+\-@\t\r]/.test(s) && typeof v === "string") s = "'" + s;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const gbp = (p: number) => (p / 100).toFixed(2);
  const iso = (t: number | null) => (t ? new Date(t).toISOString().slice(0, 10) : "");
  const lines = [
    ["entry_id", "date", "entry_type", "product", "campaign", "gross_gbp", "net_gbp", "rate_percent", "commission_gbp", "status", "eligible_from", "payout_id", "note"].join(","),
    ...rows.map((r) => [r.id, iso(r.occurred_at), r.entry_type, r.product, r.campaign, gbp(r.gross_pence), gbp(r.net_pence), (r.rate_bps / 100).toFixed(2), gbp(r.amount_pence), r.status, iso(r.eligible_at), r.payout_id, r.note].map(cell).join(",")),
  ];
  const name = `ala-statement-${org.slug ?? org.id}-${new Date().toISOString().slice(0, 10)}.csv`;
  return new Response(lines.join("\r\n") + "\r\n", {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${name}"`, "cache-control": "no-store", "x-robots-tag": "noindex" },
  });
};
