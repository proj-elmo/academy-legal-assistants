import type { APIRoute } from "astro";
import { run } from "~/lib/server/db";
import { isProduction } from "~/lib/server/env";
import { bad, json, readBody, sameOrigin } from "~/lib/web/http";

export const POST: APIRoute = async (ctx) => {
  if (!sameOrigin(ctx.request)) return bad("Forbidden", 403);
  const b = await readBody(ctx.request);
  const choice = b.choice === "analytics" ? "analytics" : "essential";
  ctx.cookies.set("ala_consent", choice, { path: "/", maxAge: 60 * 60 * 24 * 180, sameSite: "lax", secure: isProduction(), httpOnly: false });
  if (choice === "essential") ctx.cookies.delete("ala_vid", { path: "/" });
  await run("INSERT INTO consent_records (visitor, choice, policy_version, created_at) VALUES (?, ?, ?, ?)", ctx.locals.user ? "u:" + ctx.locals.user.id : ctx.locals.visitor, choice, "2026-12", Date.now());
  return json({ ok: true, choice });
};
