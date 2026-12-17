import type { APIRoute } from "astro";
import { first } from "~/lib/server/db";
import { affiliateFor, getPartner, type PartnerRow } from "~/lib/server/partners";
import { referralUrl } from "~/lib/server/referrals";
import { qrMatrix } from "~/lib/server/certification";

/**
 * QR code (SVG) for one of the signed-in affiliate's referral links. `home` is the plain referral link.
 * Administrators may fetch any affiliate's with ?p=<partner id>. ?download=1 serves it as a file.
 */
export const GET: APIRoute = async ({ params, locals, url }) => {
  const u = locals.user;
  if (!u) return new Response("Please sign in", { status: 401 });
  let partner: PartnerRow | null = null;
  const pid = url.searchParams.get("p");
  if (pid && u.role === "admin") partner = await getPartner(pid);
  else partner = await affiliateFor(u.id);
  if (!partner) return new Response("Not found", { status: 404 });
  const id = String(params.id ?? "");
  let target: string;
  if (id === "home") target = referralUrl(url.origin, partner.code, "/");
  else {
    const l = await first<{ id: string; partner_id: string; destination: string; campaign: string | null }>("SELECT id, partner_id, destination, campaign FROM referral_links WHERE id = ?", id);
    if (!l || l.partner_id !== partner.id) return new Response("Not found", { status: 404 });
    target = referralUrl(url.origin, partner.code, l.destination, l.campaign, l.id);
  }
  const m = qrMatrix(target);
  const n = m.length, q = 4;
  let path = "";
  m.forEach((row, r) => row.forEach((d, c) => { if (d) path += `M${c + q} ${r + q}h1v1h-1z`; }));
  const size = n + q * 2;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size * 8}" height="${size * 8}" role="img" aria-label="QR code for an Academy of Legal Assistants referral link" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#ffffff"/><path d="${path}" fill="#14261F"/></svg>`;
  const headers: Record<string, string> = { "content-type": "image/svg+xml; charset=utf-8", "cache-control": "private, max-age=300" };
  if (url.searchParams.get("download")) headers["content-disposition"] = `attachment; filename="ala-referral-${partner.code}-${id === "home" ? "home" : id.slice(-6)}.svg"`;
  return new Response(svg, { headers });
};
