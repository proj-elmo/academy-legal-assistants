import type { APIRoute } from "astro";
import { apiAdmin, readBody } from "~/lib/web/http";
import { getSettings, clearSettingsCache } from "~/lib/server/settings";
import { audit } from "~/lib/server/security";
import { backTo } from "~/lib/server/admin";
import { EDITABLE_SECTIONS, SECTION_TITLES, parseSection, saveSection, resetSection, type EditableSection } from "~/lib/server/admin-settings";

/** Save (or reset to defaults) one settings section. Validation lives in admin-settings.ts. */
export const POST: APIRoute = async (ctx) => {
  const me = apiAdmin(ctx);
  if (me instanceof Response) return me;
  const b = await readBody(ctx.request);
  const section = String(b.section ?? "") as EditableSection;
  if (!EDITABLE_SECTIONS.includes(section)) return backTo(ctx, b, "Unknown settings section.", "bad", "/admin/settings");
  b._back = `/admin/settings#${section}`;
  try {
    clearSettingsCache();
    const before = (await getSettings())[section];
    if (b.action === "reset") {
      await resetSection(section);
      await audit(me.id, "admin.settings_reset", section, { before }, ctx.request);
      return backTo(ctx, b, `${SECTION_TITLES[section]} reset to defaults.`, "ok");
    }
    const value = parseSection(section, b, await getSettings());
    await saveSection(section, value, me.id);
    await audit(me.id, "admin.settings_save", section, { before, after: value }, ctx.request);
    return backTo(ctx, b, `${SECTION_TITLES[section]} saved.`, "ok");
  } catch (e) {
    return backTo(ctx, b, `${SECTION_TITLES[section]} not saved: ${e instanceof Error ? e.message : "invalid input"}`, "bad");
  }
};
