import type { APIRoute } from "astro";
import { all, run } from "~/lib/server/db";
import { isProduction, sendsRealEmail } from "~/lib/server/env";
import { registeredFlow } from "~/lib/server/flows";

/**
 * Test aid for the email flows (never in production).
 *   ?action=age&days=N  move the signed-in user's registration and promotional sends N days into the past
 *   ?action=run         run the registered flow now
 *   ?action=state       the flow steps this user has received, and their flow emails in the outbox
 */
const handler: APIRoute = async ({ locals, url }) => {
  if (isProduction() || sendsRealEmail()) return new Response("Not found", { status: 404 });
  const out = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
  const u = locals.user;
  if (!u) return out({ ok: false, error: "Sign in first" }, 401);
  const action = url.searchParams.get("action") ?? "state";
  if (action === "age") {
    const ms = Math.max(0, Number(url.searchParams.get("days") ?? 1)) * 86_400_000;
    await run("UPDATE users SET created_at = created_at - ? WHERE id = ?", ms, u.id);
    await run("UPDATE notifications_sent SET sent_at = sent_at - ? WHERE user_id = ?", ms, u.id);
    return out({ ok: true });
  }
  if (action === "run") return out({ ok: true, ...(await registeredFlow()) });
  const steps = await all<{ ref: string }>("SELECT ref FROM notifications_sent WHERE user_id = ? AND kind = 'flow-registered' ORDER BY sent_at", u.id);
  const emails = await all<{ subject: string; html: string; status: string }>("SELECT subject, html, status FROM email_outbox WHERE user_id = ? AND template = 'flow-registered' ORDER BY created_at", u.id);
  return out({ ok: true, steps: steps.map((s) => s.ref), emails });
};
export const GET = handler;
