import type { APIRoute } from "astro";
import { first } from "~/lib/server/db";
import { getEnv, isProduction } from "~/lib/server/env";

/** Test aid (never in production): returns the newest sign-in URL emailed to an address. */
export const GET: APIRoute = async ({ url }) => {
  if (isProduction() || getEnv().EMAIL_PROVIDER === "resend") return new Response("Not found", { status: 404 });
  const to = (url.searchParams.get("to") ?? "").toLowerCase();
  const row = await first<{ text: string }>("SELECT text FROM email_outbox WHERE to_email = ? AND template IN ('magic-link','affiliate-verify','partner-invite','group-invite','newsletter-confirm') ORDER BY created_at DESC LIMIT 1", to);
  const m = row?.text.match(/https?:\/\/\S+\/(?:auth\/verify|insights\/briefing\/confirm)\?token=[\w%-]+/);
  return new Response(JSON.stringify({ url: m?.[0] ?? null }), { headers: { "content-type": "application/json" } });
};
