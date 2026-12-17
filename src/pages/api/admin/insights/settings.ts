import type { APIRoute } from "astro";
import { apiAdmin, readBody } from "~/lib/web/http";
import { audit } from "~/lib/server/security";
import { backTo, intIn } from "~/lib/server/admin";
import { clearSettingsCache, getSettings, saveSetting, type Settings } from "~/lib/server/settings";
import { INSIGHT_FORMATS } from "~/lib/server/insights";

/** settings.insights, saved through the same settings table and audit trail as Admin → Settings. */
export const POST: APIRoute = async (ctx) => {
  const me = apiAdmin(ctx);
  if (me instanceof Response) return me;
  const b = await readBody(ctx.request);
  b._back = "/admin/insights/settings";
  try {
    clearSettingsCache();
    const s = await getSettings();
    const before = s.insights;
    const reviewDays: Record<string, number> = {};
    for (const f of INSIGHT_FORMATS) {
      const v = b[`review_${f.id}`];
      if (v !== undefined && v !== "") reviewDays[f.id] = intIn(v, `Review interval (${f.name})`, 0, 1095);
    }
    const value: Settings["insights"] = {
      enabled: b.enabled === "1",
      perPage: intIn(b.perPage, "Articles per page", 6, 48),
      reviewDays,
      agentPublish: b.agentPublish === "allowed" ? "allowed" : "disabled",
      linkAmendments: b.linkAmendments === "direct" ? "direct" : "approval",
      newsletterBatch: intIn(b.newsletterBatch, "Newsletter batch", 1, 5000),
      newsletterDailyCap: intIn(b.newsletterDailyCap, "Newsletter daily cap", 1, 100_000),
      maxClickDepth: intIn(b.maxClickDepth, "Maximum click depth", 1, 10),
      analysis: b.analysis === "worker" ? "worker" : "offline",
    };
    if (value.newsletterBatch > value.newsletterDailyCap) throw new Error("The batch size cannot exceed the daily cap.");
    await saveSetting("insights", value, me.id);
    await audit(me.id, "admin.settings_save", "insights", { before, after: value }, ctx.request);
    return backTo(ctx, b, "Insights settings saved.");
  } catch (e) {
    return backTo(ctx, b, `Not saved: ${e instanceof Error ? e.message : "invalid input"}`, "bad");
  }
};
