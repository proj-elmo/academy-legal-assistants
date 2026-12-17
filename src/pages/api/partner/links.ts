import type { APIRoute } from "astro";
import { first, run } from "~/lib/server/db";
import { newId } from "~/lib/server/crypto";
import { audit, clean } from "~/lib/server/security";
import { cleanCampaign, safeDestination } from "~/lib/engine/commission";
import { orgAction } from "./_shared";

const MAX_ACTIVE_LINKS = 200;

/**
 * Organisation referral links: create, archive, restore. Destinations use the same allow-list as
 * affiliate links (REFERRAL_DESTINATIONS via safeDestination) plus the organisation's own published
 * co-branded pages; campaigns are normalised with cleanCampaign.
 */
export const POST: APIRoute = (ctx) =>
  orgAction(ctx, { perm: "links", back: "links", limit: 60 }, async ({ user, org, body }) => {
    const action = String(body.action ?? "create");
    if (action === "create") {
      const requested = clean(body.destination, 200);
      const destination = safeDestination(requested);
      if (destination !== requested.split("?")[0]) return { ok: false, message: "Choose a destination from the list." };
      if (destination.startsWith("/partners/")) {
        const own = await first("SELECT 1 FROM partner_pages WHERE partner_id = ? AND slug = ? AND status = 'published'", org.id, destination.slice("/partners/".length));
        if (!own) return { ok: false, message: "Links can only point to your own published co-branded page." };
      }
      const campaign = cleanCampaign(body.campaign);
      const label = clean(body.label, 60) || null;
      const n = await first<{ n: number }>("SELECT COUNT(*) AS n FROM referral_links WHERE partner_id = ? AND archived = 0", org.id);
      if ((n?.n ?? 0) >= MAX_ACTIVE_LINKS) return { ok: false, message: `You can have up to ${MAX_ACTIVE_LINKS} active links. Archive some first.` };
      const id = newId("lnk_");
      await run("INSERT INTO referral_links (id, partner_id, destination, campaign, label, archived, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)", id, org.id, destination, campaign, label, Date.now());
      await audit(user.id, "partner.link_create", org.id, { link: id, destination, campaign });
      return { ok: true, message: "Link created.", data: { id } };
    }
    if (action === "archive" || action === "restore") {
      const id = String(body.id ?? "");
      const r = await run("UPDATE referral_links SET archived = ? WHERE id = ? AND partner_id = ?", action === "archive" ? 1 : 0, id, org.id);
      if (!r.meta.changes) return { ok: false, message: "Link not found.", status: 404 };
      await audit(user.id, `partner.link_${action}`, org.id, { link: id });
      return { ok: true, message: action === "archive" ? "Link archived. It still redirects, but is hidden from your list." : "Link restored." };
    }
    return { ok: false, message: "Unknown action." };
  });

export const GET: APIRoute = () => new Response("Method not allowed", { status: 405 });
