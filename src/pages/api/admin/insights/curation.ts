import type { APIRoute } from "astro";
import { apiAdmin, readBody } from "~/lib/web/http";
import { backTo, Invalid } from "~/lib/server/admin";
import { CURATION_SLOTS, saveCurationList, saveLayout, type ListSlot } from "~/lib/server/insights-admin";

/** Homepage curation slots (see CURATION_SLOTS for names and JSON shapes). */
export const POST: APIRoute = async (ctx) => {
  const me = apiAdmin(ctx);
  if (me instanceof Response) return me;
  const b = await readBody(ctx.request);
  b._back = "/admin/insights/curation";
  try {
    if (b.action === "layout") {
      await saveLayout(String(b.layout ?? ""), me.id);
      return backTo(ctx, b, "Homepage layout saved.");
    }
    if (b.action !== "list") throw new Invalid("Unknown action.");
    const slot = String(b.slot ?? "") as ListSlot;
    if (!(slot in CURATION_SLOTS)) throw new Invalid("Unknown slot.");
    b._back = `/admin/insights/curation#${slot}`;
    // Ordered ids: one per line (the reorder buttons rewrite this field), or repeated "ids" fields.
    const ids = Array.isArray(b.ids) ? b.ids.map(String) : String(b.ids ?? "").split(/[\s,]+/);
    await saveCurationList(slot, ids.filter(Boolean), me.id);
    return backTo(ctx, b, `${CURATION_SLOTS[slot].label} saved.`);
  } catch (e) {
    return backTo(ctx, b, e instanceof Error ? e.message : "Failed.", "bad");
  }
};
