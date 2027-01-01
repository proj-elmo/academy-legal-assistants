import type { APIRoute } from "astro";
import { apiAdmin, readBody } from "~/lib/web/http";
import { audit } from "~/lib/server/security";
import { backTo } from "~/lib/server/admin";
import { getSettings, saveSetting } from "~/lib/server/settings";
import { disconnectOauth, searchConsoleJobs } from "~/lib/server/search-console";

/** Search Console: save the property, switch syncing on or off, or fetch the next days now. */
export const POST: APIRoute = async (ctx) => {
  const me = apiAdmin(ctx);
  if (me instanceof Response) return me;
  const b = await readBody(ctx.request);
  if (b.action === "settings") {
    const property = String(b.property ?? "").trim();
    if (!/^(sc-domain:[a-z0-9.-]+\.[a-z]{2,}|https?:\/\/[^\s]+\/)$/i.test(property)) {
      return backTo(ctx, b, "Enter the property as sc-domain:example.com (a Domain property) or a URL ending in / (a URL-prefix property).", "bad", "/admin/search");
    }
    const value = { property, enabled: b.enabled === "1" };
    await saveSetting("searchConsole", value, me.id);
    await audit(me.id, "admin.search_console_settings", null, value, ctx.request);
    return backTo(ctx, b, "Search Console settings saved.", "ok", "/admin/search");
  }
  if (b.action === "sync") {
    if (!(await getSettings()).searchConsole.enabled) return backTo(ctx, b, "Syncing is switched off.", "bad", "/admin/search");
    const r = (await searchConsoleJobs(Date.now(), 10)) as { fetched?: number; remaining?: number; error?: string; skipped?: string };
    await audit(me.id, "admin.search_console_sync", null, r, ctx.request);
    if (r.skipped === "no key") return backTo(ctx, b, "Connect a Google account first (see the set-up steps).", "bad", "/admin/search");
    if (r.skipped) return backTo(ctx, b, `Not synced: ${r.skipped}.`, "bad", "/admin/search");
    if (r.error) return backTo(ctx, b, r.error, "bad", "/admin/search");
    return backTo(ctx, b, `Fetched ${r.fetched ?? 0} day(s). ${r.remaining ? `${r.remaining} day(s) still to fetch; the hourly job continues.` : "The warehouse is up to date."}`, "ok", "/admin/search");
  }
  if (b.action === "disconnect") {
    await disconnectOauth();
    await audit(me.id, "admin.search_console_disconnect", null, null, ctx.request);
    return backTo(ctx, b, "Google account disconnected. Stored Search Console data is kept.", "ok", "/admin/search");
  }
  return backTo(ctx, b, "Unknown action.", "bad", "/admin/search");
};
