/**
 * Shared server handler for affiliate applications, used by the /affiliates/apply page (form post,
 * works without JavaScript) and the /api/affiliate/apply endpoint (JSON or form).
 */
import { issueMagicLink, type SessionUser } from "~/lib/server/auth";
import { applyAsAffiliate, validateApplication } from "~/lib/server/partners";
import { ipHash, limitByIp, rateLimit, verifyTurnstile } from "~/lib/server/security";
import { getSettings } from "~/lib/server/settings";

export type ApplyResult =
  | { ok: true; status: "sent" | "exists"; email: string }
  | { ok: false; status: number; error?: string; errors?: Record<string, string> };

export const COUNTRIES = [
  "United Kingdom", "Ireland", "Australia", "Canada", "France", "Germany", "India", "Malaysia", "Netherlands", "New Zealand",
  "Nigeria", "Singapore", "South Africa", "Spain", "United Arab Emirates", "United States", "Other",
];

export async function handleApplication(request: Request, body: Record<string, unknown>, user: SessionUser | null | undefined): Promise<ApplyResult> {
  const s = await getSettings();
  if (!s.affiliates.enabled) return { ok: false, status: 403, error: "The affiliate programme is not accepting applications at the moment." };
  // Honeypot: the hidden "url" field is left empty by people.
  if (body.url) return { ok: false, status: 400, error: "Please try again." };
  // A signed-in applicant applies with their account email, so the affiliate role joins that account.
  const input = { ...body, email: user ? user.email : body.email, name: body.name || user?.name };
  const v = validateApplication(input);
  if (!v.ok) return { ok: false, status: 422, errors: v.errors, error: "Please correct the highlighted fields." };
  if (!(await verifyTurnstile(typeof body["cf-turnstile-response"] === "string" ? body["cf-turnstile-response"] : null, request))) {
    return { ok: false, status: 400, error: "We could not verify you are human. Please try again." };
  }
  if (!(await limitByIp(request, "affiliate-apply", 6, 3600)) || !(await rateLimit("aff-apply:" + v.app.email, 4, 3600))) {
    return { ok: false, status: 429, error: "Too many applications. Please wait a while and try again." };
  }
  const r = await applyAsAffiliate(v.app, { ipHash: await ipHash(request), userId: user?.id ?? null });
  // Only a signed-in applicant (who can only apply with their own address) is told an account exists.
  // Anyone else sees the usual "check your email" reply, and the address's owner gets a sign-in link.
  if (r.status === "exists" && !user) {
    await issueMagicLink({ email: v.app.email, purpose: "login", redirect: "/affiliate" }).catch(() => null);
    return { ok: true, status: "sent", email: v.app.email };
  }
  return { ok: true, status: r.status, email: v.app.email };
}
