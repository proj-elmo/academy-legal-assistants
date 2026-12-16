import type { APIRoute } from "astro";
import { first } from "~/lib/server/db";
import { getEnv, isProduction } from "~/lib/server/env";
import { simulateNextInstalment } from "~/lib/server/payments";

/**
 * Test aid (never in production): simulate the next instalment of a mock instalment plan.
 * ?outcome=pay (default) | fail; ?all=1 pays every remaining instalment; ?email=<address>
 * (defaults to the signed-in user). GET or POST.
 */
const handler: APIRoute = async ({ url, locals }) => {
  if (isProduction() || getEnv().EMAIL_PROVIDER === "resend") return new Response("Not found", { status: 404 });
  const res = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
  const email = (url.searchParams.get("email") ?? locals.user?.email ?? "").toLowerCase();
  const user = email ? await first<{ id: string }>("SELECT id FROM users WHERE email = ?", email) : null;
  if (!user) return res({ ok: false, error: "Sign in first (or pass ?email=)" }, 401);
  const outcome = url.searchParams.get("outcome") === "fail" ? "failed" : "paid";
  try {
    let r = await simulateNextInstalment(user.id, outcome);
    if (outcome === "paid" && url.searchParams.get("all") === "1") {
      for (let i = 0; i < 24 && !r.done; i++) r = await simulateNextInstalment(user.id, "paid");
    }
    return res({ ok: true, outcome, ...r });
  } catch (e) {
    return res({ ok: false, error: e instanceof Error ? e.message : "failed" }, 400);
  }
};
export const GET = handler;
export const POST = handler;
