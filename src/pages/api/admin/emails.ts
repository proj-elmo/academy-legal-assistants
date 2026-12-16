import type { APIRoute } from "astro";
import { apiAdmin, readBody } from "~/lib/web/http";
import { getSettings, saveSetting, clearSettingsCache } from "~/lib/server/settings";
import { TEMPLATE_IDS, type TemplateId } from "~/lib/server/email";
import { audit } from "~/lib/server/security";
import { backTo, str, Invalid } from "~/lib/server/admin";

/** Save or clear a subject/intro override for one email template (settings.emailOverrides). */
export const POST: APIRoute = async (ctx) => {
  const me = apiAdmin(ctx);
  if (me instanceof Response) return me;
  const b = await readBody(ctx.request);
  const t = String(b.template ?? "") as TemplateId;
  if (!TEMPLATE_IDS.includes(t)) return backTo(ctx, b, "Unknown template.", "bad", "/admin/emails");
  try {
    clearSettingsCache();
    const all = { ...(await getSettings()).emailOverrides };
    const before = all[t] ?? null;
    if (b.action === "clear") delete all[t];
    else {
      const subject = str(b.subject, "Subject", 160).replace(/[\r\n]+/g, " ");
      const intro = str(b.intro, "Intro", 600);
      if (!subject && !intro) delete all[t];
      else all[t] = { ...(subject ? { subject } : {}), ...(intro ? { intro } : {}) };
    }
    // Overrides are merged key-by-key on read, so store the full map and keep removed templates out.
    await saveSetting("emailOverrides", all, me.id);
    await audit(me.id, "admin.email_override", t, { before, after: all[t] ?? null }, ctx.request);
    return backTo(ctx, b, all[t] ? `Override for ${t} saved.` : `Override for ${t} removed.`, "ok", "/admin/emails");
  } catch (e) {
    return backTo(ctx, b, e instanceof Invalid ? e.message : "Could not save override.", "bad", "/admin/emails");
  }
};
