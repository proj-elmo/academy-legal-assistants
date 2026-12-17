import type { APIRoute } from "astro";
import { apiAdmin, readBody } from "~/lib/web/http";
import { backTo, Invalid, str } from "~/lib/server/admin";
import { addRedirect, removeRedirect } from "~/lib/server/insights-admin";

const slugOf = (v: unknown, label: string) => {
  const s = str(v, label, 120, true).replace(/^https?:\/\/[^/]+/, "").replace(/^\/?insights\//, "").replace(/^\/+|\/+$/g, "");
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s) || s.length > 120) throw new Invalid(`${label}: use the article slug (the part after /insights/).`);
  return s;
};

/** Approved permanent redirects between /insights/<slug> URLs. Every change needs explicit approval and a reason, and is audited. */
export const POST: APIRoute = async (ctx) => {
  const me = apiAdmin(ctx);
  if (me instanceof Response) return me;
  const b = await readBody(ctx.request);
  b._back = "/admin/insights/redirects";
  try {
    if (b.action === "add") {
      const warning = await addRedirect(slugOf(b.from, "From"), slugOf(b.to, "To"), str(b.reason, "Reason", 300, true), b.approve === "1", me.id);
      return backTo(ctx, b, warning ? `Redirect saved. Note: ${warning}` : "Redirect saved.", warning ? "info" : "ok");
    }
    if (b.action === "remove") {
      if (b.approve !== "1") throw new Invalid("Tick the box to approve removing this redirect.");
      await removeRedirect(str(b.from, "From", 120, true), str(b.reason, "Reason", 300, true), me.id);
      return backTo(ctx, b, "Redirect removed. The old URL now answers 404 unless an article uses it.");
    }
    throw new Invalid("Unknown action.");
  } catch (e) {
    return backTo(ctx, b, e instanceof Error ? e.message : "Failed.", "bad");
  }
};
