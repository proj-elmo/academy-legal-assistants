import type { APIRoute } from "astro";
import { bad, json, readBody, sameOrigin } from "~/lib/web/http";
import { handleApplication } from "~/components/affiliates/application";

/**
 * POST /api/affiliate/apply — JSON or form. Public (no sign-in needed), same-origin only, rate-limited
 * per network and per email address, Turnstile-checked when configured. A signed-in user applies with
 * their account email. Responds { ok, status: "sent" | "exists" } or { ok: false, error, errors }.
 */
export const POST: APIRoute = async ({ request, locals }) => {
  if (!sameOrigin(request)) return bad("Cross-origin request refused", 403);
  let body: Record<string, unknown>;
  try { body = await readBody(request); } catch { return bad("Request too large", 413); }
  const r = await handleApplication(request, body, locals.user);
  if (!r.ok) return json({ ok: false, error: r.error, errors: r.errors ?? {} }, r.status);
  return json({ ok: true, status: r.status, message: r.status === "exists" ? "An affiliate account already exists for this email address. Sign in to open your dashboard." : "Check your email for a link to confirm your address." });
};
