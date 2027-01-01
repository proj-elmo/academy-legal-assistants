import type { APIRoute } from "astro";
import { timingSafeEqual } from "~/lib/server/crypto";
import { completeOauth } from "~/lib/server/search-console";
import { getSettings, saveSetting } from "~/lib/server/settings";
import { audit } from "~/lib/server/security";
import { flash } from "~/lib/web/http";

/** Google returns here after Connect with Google. */
export const GET: APIRoute = async (ctx) => {
  const me = ctx.locals.user;
  if (me?.role !== "admin") return new Response("Not found", { status: 404 });
  const q = ctx.url.searchParams;
  const expected = ctx.cookies.get("ala_gsc_state")?.value ?? "";
  ctx.cookies.delete("ala_gsc_state", { path: "/api/admin/search-console" });
  const back = (m: string, k: "ok" | "bad") => { flash(ctx, m, k); return ctx.redirect("/admin/search", 303); };
  if (q.get("error")) return back(`Google sign-in was cancelled (${q.get("error")}).`, "bad");
  const state = q.get("state") ?? "";
  if (!expected || !state || !timingSafeEqual(state, expected)) return back("The sign-in link expired. Select Connect with Google again.", "bad");
  const code = q.get("code");
  if (!code) return back("Google did not return a sign-in code.", "bad");
  try {
    const r = await completeOauth(ctx.url.origin, code, me.id);
    const s = await getSettings();
    let note = "";
    if (!r.sites.includes(s.searchConsole.property)) {
      const pick = r.sites.find((x) => x.startsWith("sc-domain:")) ?? r.sites[0];
      if (pick) { await saveSetting("searchConsole", { ...s.searchConsole, property: pick }, me.id); note = ` Property set to ${pick}.`; }
      else note = " That account cannot see any verified Search Console property yet.";
    }
    await audit(me.id, "admin.search_console_connect", null, { account: r.email, sites: r.sites.length }, ctx.request);
    return back(`Connected to Search Console as ${r.email ?? "your Google account"}.${note} Select Fetch now to start.`, r.sites.length ? "ok" : "bad");
  } catch (e) {
    return back(String((e as Error).message).slice(0, 280), "bad");
  }
};
