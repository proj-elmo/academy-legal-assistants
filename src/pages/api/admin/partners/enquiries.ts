import type { APIRoute } from "astro";
import { apiAdmin, readBody } from "~/lib/web/http";
import { first, run } from "~/lib/server/db";
import { audit } from "~/lib/server/security";
import { backTo, Invalid, str } from "~/lib/server/admin";
import { ORG_TYPES, createOrganisation } from "~/lib/server/partners";

const STATUSES = ["new", "contacted", "qualified", "converted", "declined"];

/** Partnership enquiries: status workflow, notes and conversion into an organisation account. */
export const POST: APIRoute = async (ctx) => {
  const me = apiAdmin(ctx);
  if (me instanceof Response) return me;
  const b = await readBody(ctx.request);
  const back = "/admin/partners/enquiries";
  try {
    const e = await first<{ id: string; org_name: string; email: string; contact_name: string; org_type: string | null; website: string | null; status: string; partner_id: string | null; notes: string | null }>(
      "SELECT * FROM partner_enquiries WHERE id = ?", String(b.id ?? ""),
    );
    if (!e) throw new Invalid("Enquiry not found.");
    if (b.action === "update") {
      const status = String(b.status);
      if (!STATUSES.includes(status)) throw new Invalid("Unknown status.");
      if (status === "converted" && !e.partner_id) throw new Invalid("Use “Convert to organisation” to mark an enquiry converted.");
      const notes = str(b.notes, "Notes", 4000);
      await run("UPDATE partner_enquiries SET status = ?, notes = ?, updated_at = ? WHERE id = ?", status, notes || null, Date.now(), e.id);
      await audit(me.id, "partner_enquiry.update", e.id, { from: e.status, to: status, notesChanged: (notes || null) !== e.notes }, ctx.request);
      return backTo(ctx, b, `Enquiry from ${e.org_name} saved (${status}).`, "ok", back);
    }
    if (b.action === "convert") {
      if (e.partner_id) throw new Invalid("This enquiry has already been converted.");
      const orgType = ORG_TYPES.some((o) => o.id === e.org_type) ? e.org_type : "other";
      const id = await createOrganisation({ name: e.org_name, email: e.email, contactName: e.contact_name, orgType, website: e.website, enquiryId: e.id }, me.id);
      b._back = `/admin/partners/organisations/${id}`;
      return backTo(ctx, b, `${e.org_name} created from the enquiry. An invitation was sent to ${e.email}. Set the commercial terms next.`, "ok", back);
    }
    throw new Invalid("Unknown action.");
  } catch (err) {
    return backTo(ctx, b, err instanceof Error ? err.message : "Failed.", "bad", back);
  }
};
