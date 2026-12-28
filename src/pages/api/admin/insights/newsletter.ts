import type { APIRoute } from "astro";
import { apiAdmin, readBody } from "~/lib/web/http";
import { all, run } from "~/lib/server/db";
import { audit } from "~/lib/server/security";
import { backTo, Invalid, str } from "~/lib/server/admin";
import { subscriberTopics } from "~/lib/server/newsletter";
import { clearSettingsCache, getSettings, saveSetting } from "~/lib/server/settings";
import { IMPORT_MAX, importSubscribers, parseImport } from "~/lib/server/newsletter-public";

/** Subscriber management: manual unsubscribe and import of consented lists (audited). Tokens are never exposed. */
export const POST: APIRoute = async (ctx) => {
  const me = apiAdmin(ctx);
  if (me instanceof Response) return me;
  const b = await readBody(ctx.request);
  b._back = typeof b._back === "string" && b._back.startsWith("/admin/email-marketing") ? b._back : "/admin/email-marketing/subscribers";
  try {
    if (b.action === "settings") {
      const cap = Math.round(Number(b.newsletterDailyCap)), batch = Math.round(Number(b.newsletterBatch));
      if (!Number.isFinite(cap) || cap < 1 || cap > 100_000) throw new Invalid("Emails per day must be between 1 and 100,000.");
      if (!Number.isFinite(batch) || batch < 1 || batch > 5000) throw new Invalid("Emails per batch must be between 1 and 5,000.");
      if (batch > cap) throw new Invalid("The batch size cannot be larger than the daily limit.");
      clearSettingsCache();
      const before = (await getSettings()).insights;
      const after = { ...before, newsletterDailyCap: cap, newsletterBatch: batch };
      await saveSetting("insights", after, me.id);
      await audit(me.id, "admin.settings_save", "email-marketing", { before: { cap: before.newsletterDailyCap, batch: before.newsletterBatch }, after: { cap, batch } }, ctx.request);
      return backTo(ctx, b, "Sending settings saved.", "ok");
    }
    if (b.action === "import") {
      if (b.confirm_consent !== "1") throw new Invalid("Confirm that everyone on the list agreed to receive marketing email from the Academy.");
      const consentWhere = str(b.consent_where, "Where they agreed", 300, true);
      const label = str(b.label, "List name", 60, true);
      const when = str(b.consent_date, "Date", 10);
      const consentAt = when ? Date.parse(`${when}T12:00:00Z`) : null;
      if (when && (!Number.isFinite(consentAt) || consentAt! > Date.now())) throw new Invalid("Enter a valid date in the past, or leave it blank.");
      let text = String(b.list ?? "");
      const file = b.file;
      if (file && typeof file === "object" && "text" in file && (file as File).size > 0) {
        const f = file as File;
        if (f.size > 2_000_000) throw new Invalid("The file is too large. Upload a CSV file under 2 MB.");
        if (!/\.(csv|tsv|txt)$/i.test(f.name) && !/csv|text\/plain|tab-separated/.test(f.type)) throw new Invalid("Upload a CSV file. In Excel or Google Sheets, use Save as or Download, then CSV.");
        const fileText = await f.text();
        text = text.trim() ? `${text}\n${fileText}` : fileText;
      }
      if (!text.trim()) throw new Invalid("Choose a CSV file or paste email addresses.");
      const { rows, invalid } = parseImport(text.slice(0, 2_000_000));
      if (!rows.length) throw new Invalid("No valid email addresses found. Check that the file has a column of email addresses.");
      if (rows.length > IMPORT_MAX) throw new Invalid(`Import at most ${IMPORT_MAX} addresses at a time.`);
      const r = await importSubscribers({ rows, consentWhere, consentAt, label }, me.id);
      const skipped = [r.skippedActive && `${r.skippedActive} already subscribed`, r.skippedPending && `${r.skippedPending} awaiting confirmation`, r.skippedOptedOut && `${r.skippedOptedOut} previously unsubscribed or bounced, not re-added`, invalid.length && `${invalid.length} not valid addresses`].filter(Boolean).join("; ");
      return backTo(ctx, b, `Imported ${r.added} subscriber${r.added === 1 ? "" : "s"}.${skipped ? ` Skipped: ${skipped}.` : ""}`, "ok");
    }
    if (b.action !== "unsubscribe") throw new Invalid("Unknown action.");
    const id = str(b.id, "Subscriber", 60, true);
    const r = await run("UPDATE newsletter_subscribers SET status = 'unsubscribed', unsubscribe_reason = 'admin', unsubscribed_at = ? WHERE id = ? AND status != 'unsubscribed'", Date.now(), id);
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
