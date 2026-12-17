import type { APIRoute } from "astro";
import { apiAdmin, readBody } from "~/lib/web/http";
import { first, parseJson, run } from "~/lib/server/db";
import { audit } from "~/lib/server/security";
import { backTo, Invalid, str } from "~/lib/server/admin";
import { getSettings } from "~/lib/server/settings";
import { getPartner } from "~/lib/server/partners";
import { issuePartnerCode } from "~/lib/server/admin-partners";

/** Risk and compliance queue: dismiss or action a flag (with a note), or issue the code a partner requested. */
export const POST: APIRoute = async (ctx) => {
  const me = apiAdmin(ctx);
  if (me instanceof Response) return me;
  const b = await readBody(ctx.request);
  const back = "/admin/partners/flags";
  try {
    const f = await first<{ id: string; partner_id: string | null; kind: string; status: string; detail_json: string | null }>("SELECT * FROM partner_flags WHERE id = ?", String(b.id ?? ""));
    if (!f) throw new Invalid("Flag not found.");
    if (f.status !== "open") throw new Invalid("This flag has already been resolved.");
    const note = str(b.note, "Note", 500);
    const resolve = async (status: "dismissed" | "actioned", extra: Record<string, unknown> = {}) => {
      const detail = { ...parseJson<Record<string, unknown>>(f.detail_json, {}), resolution: { status, note: note || null, by: me.id, ...extra } };
      await run("UPDATE partner_flags SET status = ?, resolved_by = ?, resolved_at = ?, detail_json = ? WHERE id = ?", status, me.id, Date.now(), JSON.stringify(detail), f.id);
      await audit(me.id, `partner_flag.${status}`, f.id, { partner: f.partner_id, kind: f.kind, note: note || null, ...extra }, ctx.request);
    };
    if (b.action === "dismiss" || b.action === "action") {
      if (note.length < 3) throw new Invalid("Add a short note explaining the decision.");
      await resolve(b.action === "dismiss" ? "dismissed" : "actioned");
      return backTo(ctx, b, `Flag ${b.action === "dismiss" ? "dismissed" : "marked actioned"}.`, "ok", back);
    }
    if (b.action === "issue-code") {
      if (f.kind !== "code-request" || !f.partner_id) throw new Invalid("Only code requests can issue a code.");
      const p = await getPartner(f.partner_id);
      if (!p) throw new Invalid("Partner not found.");
      if (p.status !== "active") throw new Invalid("The partner is not active; dismiss the request instead.");
      const s = await getSettings();
      const d = parseJson<Record<string, any>>(f.detail_json, {});
      const percent = s.affiliates.allowedCodePercents.includes(Number(b.percent ?? d.percent)) ? Number(b.percent ?? d.percent) : s.affiliates.allowedCodePercents[0];
      const code = await issuePartnerCode(p, { code: b.code ?? d.preferred ?? d.code ?? "", percent, product: b.product ?? d.product ?? "certification" }, me.id, s.affiliates.allowedCodePercents, ctx.request);
      await resolve("actioned", { code });
      return backTo(ctx, b, `Code ${code} (${percent}% off) issued to ${p.name}.`, "ok", back);
    }
    throw new Invalid("Unknown action.");
  } catch (e) {
    return backTo(ctx, b, e instanceof Error ? e.message : "Failed.", "bad", back);
  }
};
