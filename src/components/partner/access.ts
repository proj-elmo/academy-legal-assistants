/**
 * Access control for the organisation dashboards (/partner/<id>/...).
 *
 * - Signed-out visitors are sent to sign in.
 * - Anyone who is not a member of the organisation (and is not a site administrator) gets 404, so the
 *   existence of other organisations' accounts is not disclosed.
 * - Members whose role lacks the permission get 403.
 */
import type { AstroGlobal } from "astro";
import { pageUser } from "~/lib/web/http";
import { can, getPartner, roleIn, type PartnerRole, type PartnerRow } from "~/lib/server/partners";
import type { SessionUser } from "~/lib/server/auth";

export interface OrgAccess { user: SessionUser; org: PartnerRow; role: PartnerRole }

export const ORG_TABS: { href: string; label: string; perm: string }[] = [
  { href: "", label: "Overview", perm: "view" },
  { href: "links", label: "Links & campaigns", perm: "links" },
  { href: "groups", label: "Group enrolments", perm: "groups" },
  { href: "commissions", label: "Commission", perm: "commission" },
  { href: "team", label: "Team", perm: "team" },
  { href: "page", label: "Co-branded page", perm: "view" },
];

export function forbidden(message = "Your role in this organisation does not include this area. Ask an owner or administrator if you need access.") {
  return new Response(
    `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="robots" content="noindex"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Not permitted · Academy of Legal Assistants</title><style>@font-face{font-family:"Gill Sans Nova";src:url("/fonts/GillSansNova-Book.woff2") format("woff2");font-weight:400}</style></head><body style="margin:0;background:#F7F3EA;color:#1C2321;font:18px/1.6 'Gill Sans Nova','Gill Sans','Gill Sans MT',system-ui,sans-serif">
<main style="max-width:40rem;margin:12vh auto;padding:0 1.5rem"><p style="letter-spacing:.18em;text-transform:uppercase;font-size:.75rem;color:#775C1E;font-weight:600">403 · Not permitted</p>
<h1 style="font-weight:400;color:#14261F;font-size:2.2rem;line-height:1.15;margin:0 0 .6em">This part of the dashboard is not available to you</h1><p>${message}</p><p><a href="/partner" style="color:#1D362C">Back to your organisations</a></p></main></body></html>`,
    { status: 403, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } },
  );
}

const notFound = () => new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });

/** Resolve the organisation in the URL and check the signed-in user's permission. */
export async function orgAccess(Astro: AstroGlobal, perm: string): Promise<OrgAccess | Response> {
  const u = pageUser(Astro);
  if (u instanceof Response) return u;
  const id = String(Astro.params.id ?? "");
  if (!/^org_[\w-]{4,40}$/.test(id)) return notFound();
  const org = await getPartner(id);
  if (!org || org.kind !== "organisation") return notFound();
  const role = await roleIn(org.id, u);
  if (!role) return notFound();
  if (!can(role, perm)) return forbidden();
  return { user: u, org, role };
}

export const ROLE_LABELS: Record<PartnerRole, string> = {
  owner: "Owner", admin: "Administrator", marketer: "Marketer", analyst: "Analyst", "group-manager": "Group manager",
};
export const ROLE_HELP: Record<PartnerRole, string> = {
  owner: "Everything, including payout details. At least one owner is required.",
  admin: "Everything except payout details.",
  marketer: "Referral links, campaigns and performance reports.",
  analyst: "Performance reports and the commission statement (read-only).",
  "group-manager": "Group enrolments: seats, invitations, access codes and group progress.",
};
