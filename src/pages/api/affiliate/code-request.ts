import type { APIRoute } from "astro";
import { readBody } from "~/lib/web/http";
import { apiAffiliate, reply } from "~/components/affiliate/api";
import { first } from "~/lib/server/db";
import { audit, clean, rateLimit } from "~/lib/server/security";
import { getSettings } from "~/lib/server/settings";
import { claimIssues } from "~/lib/engine/commission";
import { raiseFlag } from "~/lib/server/partners";

/**
 * Request a promotional code. Affiliates never create discounts: this records a request
 * (partner_flags kind 'code-request', severity 'info') for an administrator to review and issue.
 *   { percent, preferred?, purpose? }
 */
export const POST: APIRoute = async (ctx) => {
  const g = await apiAffiliate(ctx);
  if (g instanceof Response) return g;
  const { partner, user } = g;
  const back = "/affiliate/codes";
  let b: Record<string, any>;
  try { b = await readBody(ctx.request); } catch { return reply(ctx, back, { ok: false, error: "Request too large", status: 413 }); }
  if (!(await rateLimit(`aff-code-req:${partner.id}`, 5, 86400))) return reply(ctx, back, { ok: false, error: "Please wait before sending another request.", status: 429 });
  const s = await getSettings();
  const percent = Number(b.percent);
  if (!s.affiliates.allowedCodePercents.includes(percent)) return reply(ctx, back, { ok: false, error: "Choose one of the discounts offered" });
  const preferred = clean(b.preferred, 20).toUpperCase().replace(/\s+/g, "");
  if (preferred && !/^[A-Z0-9]{4,16}$/.test(preferred)) return reply(ctx, back, { ok: false, error: "A preferred code may use 4 to 16 letters and digits only" });
  const purpose = clean(b.purpose, 400);
  const issues = claimIssues(purpose);
  if (issues.length) return reply(ctx, back, { ok: false, error: `Please remove wording the programme does not allow: ${issues.join(", ")}` });
  const open = await first("SELECT 1 FROM partner_flags WHERE partner_id = ? AND kind = 'code-request' AND status = 'open'", partner.id);
  if (open) return reply(ctx, back, { ok: false, error: "You already have a code request awaiting review." });
  await raiseFlag(partner.id, "code-request", "info", { percent, preferred: preferred || null, purpose: purpose || null, requestedBy: user.id, requestedAt: Date.now() });
  await audit(user.id, "affiliate.code_requested", partner.id, { percent, preferred: preferred || null });
  return reply(ctx, back, { ok: true, message: "Request sent. The Academy team will review it and issue a code if it fits the discount policy." });
};
