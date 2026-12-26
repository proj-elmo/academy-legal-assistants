import type { APIRoute } from "astro";
import { apiAdmin, readBody } from "~/lib/web/http";
import { all, run } from "~/lib/server/db";
import { audit } from "~/lib/server/security";
import { backTo, Invalid, str } from "~/lib/server/admin";
import { subscriberTopics } from "~/lib/server/newsletter";

/** Subscriber management: manual unsubscribe (audited). Tokens are never exposed. */
export const POST: APIRoute = async (ctx) => {
  const me = apiAdmin(ctx);
  if (me instanceof Response) return me;
  const b = await readBody(ctx.request);
  b._back = typeof b._back === "string" && b._back.startsWith("/admin/insights/newsletter") ? b._back : "/admin/insights/newsletter";
  try {
    if (b.action !== "unsubscribe") throw new Invalid("Unknown action.");
    const id = str(b.id, "Subscriber", 60, true);
    const r = await run("UPDATE newsletter_subscribers SET status = 'unsubscribed', unsubscribed_at = ? WHERE id = ? AND status != 'unsubscribed'", Date.now(), id);
    if (!r.meta.changes) throw new Invalid("Subscriber not found or already unsubscribed.");
    await audit(me.id, "newsletter.admin_unsubscribed", id, { reason: str(b.reason, "Reason", 200) || null }, ctx.request);
    return backTo(ctx, b, "Subscriber unsubscribed. They will receive no further editions.");
  } catch (e) {
    return backTo(ctx, b, e instanceof Error ? e.message : "Failed.", "bad");
  }
};

const csv = (v: unknown) => { const s = String(v ?? ""); return /[",\n\r]/.test(s) || /^[=+\-@\t\r]/.test(s) ? `"${(/^[=+\-@\t\r]/.test(s) ? "'" : "") + s.replace(/"/g, '""')}"` : s; };
const iso = (t: number | null) => (t ? new Date(t).toISOString() : "");

/** CSV export of active subscribers for the administrator (audited). */
export const GET: APIRoute = async (ctx) => {
  const me = apiAdmin(ctx);
  if (me instanceof Response) return me;
  const rows = await all<{ email: string; name: string | null; prefs_json: string | null; source: string | null; source_ref: string | null; consent_at: number | null; confirmed_at: number | null }>(
    "SELECT email, name, prefs_json, source, source_ref, consent_at, confirmed_at FROM newsletter_subscribers WHERE status = 'active' ORDER BY confirmed_at");
  await audit(me.id, "newsletter.export", null, { rows: rows.length }, ctx.request);
  const out = ["email,name,topics,source,partner_code,consent_at,confirmed_at", ...rows.map((r) => [r.email, r.name, subscriberTopics(r.prefs_json).join(" "), r.source, r.source_ref, iso(r.consent_at), iso(r.confirmed_at)].map(csv).join(","))].join("\r\n");
  return new Response(out, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="ala-briefing-active-${new Date().toISOString().slice(0, 10)}.csv"`, "cache-control": "no-store" } });
};
