import type { APIRoute } from "astro";
import { CAMPAIGN_EVENTS, recordEvent, resolveContext, type CampaignEvent } from "~/lib/server/campaigns";
import { limitByIp } from "~/lib/server/security";
import { bad, json, sameOrigin } from "~/lib/web/http";

/**
 * Landing page interactions (CTA clicks, pricing seen, directory and demo use). Public, so the request
 * must be same-origin, small and within a per-IP rate limit. Holds the campaign context and an event
 * name only; the visitor is the same daily-rotating hash (or consented id) used by page analytics.
 * Unknown campaigns, drafts and previews are ignored.
 */
export const POST: APIRoute = async (ctx) => {
  if (!sameOrigin(ctx.request)) return bad("Cross-origin request refused", 403);
  const text = await ctx.request.text();
  if (text.length > 500) return bad("Request too large", 413);
  if (!(await limitByIp(ctx.request, "campaign-event", 120, 600))) return bad("Too many requests", 429);
  let b: Record<string, unknown> = {};
  try { const v = JSON.parse(text || "{}"); if (v && typeof v === "object" && !Array.isArray(v)) b = v; } catch { /* ignore */ }
  const event = String(b.event ?? "") as CampaignEvent;
  if (!CAMPAIGN_EVENTS.includes(event)) return bad("Unknown event");
  const c = await resolveContext(b.cx);
  if (c) await recordEvent(c.campaignId, c.variant, ctx.locals.visitor, event);
  return json({ ok: true });
};
