import type { APIRoute } from "astro";
import { fulfilEnrolment } from "~/lib/server/payments";
import { getEnv, isProduction } from "~/lib/server/env";

/** Test aid (never in production): enrols the signed-in user without payment. GET or POST. */
const handler: APIRoute = async ({ locals, url, redirect }) => {
  if (isProduction() || getEnv().EMAIL_PROVIDER === "resend") return new Response("Not found", { status: 404 });
  const u = locals.user;
  if (!u) return new Response(JSON.stringify({ ok: false, error: "Sign in first" }), { status: 401, headers: { "content-type": "application/json" } });
  await fulfilEnrolment({ userId: u.id, amount: 0, provider: "dev", providerRef: `dev-${u.id}` });
  const next = url.searchParams.get("next");
  if (next && next.startsWith("/") && !next.startsWith("//")) return redirect(next);
  return new Response(JSON.stringify({ ok: true }), { headers: { "content-type": "application/json" } });
};
export const GET = handler;
export const POST = handler;
