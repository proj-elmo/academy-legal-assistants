import type { APIRoute } from "astro";
import { readBody } from "~/lib/web/http";
import { apiAffiliate, reply } from "~/components/affiliate/api";
import { first, run } from "~/lib/server/db";
import { newId } from "~/lib/server/crypto";
import { audit, clean, rateLimit } from "~/lib/server/security";
import { referralUrl } from "~/lib/server/referrals";
import { REFERRAL_DESTINATIONS, cleanCampaign } from "~/lib/engine/commission";
import { liveArticleTitle } from "~/lib/server/insights-partner";

const MAX_ACTIVE_LINKS = 200;

/**
 * Referral links for the signed-in affiliate.
 *   { destination, campaign?, label? }           create (destination must be on the allow-list)
 *   { action: "archive" | "restore", id }        archive or restore one of the affiliate's own links
 */
export const POST: APIRoute = async (ctx) => {
  const g = await apiAffiliate(ctx);
  if (g instanceof Response) return g;
  const { partner, user } = g;
  const back = "/affiliate/links";
  let b: Record<string, any>;
  try { b = await readBody(ctx.request); } catch { return reply(ctx, back, { ok: false, error: "Request too large", status: 413 }); }
  const action = String(b.action ?? "create");

  if (action === "archive" || action === "restore") {
    const id = clean(b.id, 40);
    const l = await first<{ id: string; partner_id: string }>("SELECT id, partner_id FROM referral_links WHERE id = ?", id);
    if (!l || l.partner_id !== partner.id) return reply(ctx, back, { ok: false, error: "Link not found", status: 404 });
    await run("UPDATE referral_links SET archived = ? WHERE id = ?", action === "archive" ? 1 : 0, id);
    return reply(ctx, back, { ok: true, message: action === "archive" ? "Link archived. It still redirects visitors, but no longer appears in your active list." : "Link restored." });
  }
  if (action !== "create") return reply(ctx, back, { ok: false, error: "Unknown action" });

  if (!(await rateLimit(`aff-link:${partner.id}`, 30, 3600))) return reply(ctx, back, { ok: false, error: "You have created a lot of links in the last hour. Please try again later.", status: 429 });
  const destination = String(b.destination ?? "/");
  if (!REFERRAL_DESTINATIONS.some((d) => d.path === destination) && !(await liveArticleTitle(destination))) return reply(ctx, back, { ok: false, error: "Choose a destination from the list" });
  const campaign = cleanCampaign(b.campaign);
  const label = clean(b.label, 80) || null;
  const n = await first<{ n: number }>("SELECT COUNT(*) AS n FROM referral_links WHERE partner_id = ? AND archived = 0", partner.id);
  if ((n?.n ?? 0) >= MAX_ACTIVE_LINKS) return reply(ctx, back, { ok: false, error: `You can have up to ${MAX_ACTIVE_LINKS} active links. Archive some first.` });
  const id = newId("lnk_");
  await run("INSERT INTO referral_links (id, partner_id, destination, campaign, label, archived, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)", id, partner.id, destination, campaign, label, Date.now());
  await audit(user.id, "affiliate.link_created", partner.id, { id, destination, campaign });
  const url = referralUrl(ctx.url.origin, partner.code, destination, campaign, id);
  return reply(ctx, back, { ok: true, message: "Link created.", data: { link: { id, destination, campaign, label, url } } });
};
