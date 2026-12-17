/**
 * Access to the affiliate dashboard (/affiliate/*).
 * - Signed-in users whose account has an affiliate partner see their own account.
 * - Site administrators may view any affiliate read-only with ?p=<partner id>.
 * - Everyone else gets a state page (no affiliate account, pending, suspended, ...).
 */
import type { AstroGlobal } from "astro";
import type { SessionUser } from "~/lib/server/auth";
import { pageUser } from "~/lib/web/http";
import { affiliateFor, getPartner, programmeDefaults, type PartnerRow } from "~/lib/server/partners";
import { first } from "~/lib/server/db";
import { getSettings, type Settings } from "~/lib/server/settings";
import { DAY_MS, rateBps, tierFor } from "~/lib/engine/commission";

export interface AffiliateCtx {
  user: SessionUser;
  /** The affiliate account being viewed (any status), or null when the user has none. */
  partner: PartnerRow | null;
  /** The same partner, only when its status is active: pages load data only when this is set. */
  active: PartnerRow | null;
  readOnly: boolean;
  /** Query string to carry the admin's ?p= through the sub-navigation. */
  q: string;
  settings: Settings;
}

export async function affiliateContext(Astro: AstroGlobal): Promise<AffiliateCtx | Response> {
  const u = pageUser(Astro);
  if (u instanceof Response) return u;
  const settings = await getSettings();
  const pid = Astro.url.searchParams.get("p");
  let partner: PartnerRow | null = null;
  let readOnly = false;
  if (pid && u.role === "admin") {
    const p = await getPartner(pid);
    if (!p || p.kind !== "affiliate") return new Response("Not found", { status: 404 });
    const own = await affiliateFor(u.id);
    partner = p;
    readOnly = own?.id !== p.id;
  } else {
    partner = await affiliateFor(u.id);
  }
  return {
    user: u, partner, active: partner?.status === "active" ? partner : null, readOnly,
    q: readOnly && partner ? `?p=${encodeURIComponent(partner.id)}` : "", settings,
  };
}

/** Eligible enrolments in the trailing 30 days (what tiers are measured on). */
export async function enrolments30d(partnerId: string, at = Date.now()) {
  const r = await first<{ n: number }>(
    "SELECT COUNT(DISTINCT order_attribution_id) AS n FROM commissions WHERE partner_id = ? AND entry_type = 'accrual' AND occurred_at > ? AND status != 'reversed'",
    partnerId, at - 30 * DAY_MS,
  );
  return r?.n ?? 0;
}

/** Current tier, effective rate and the next tier for an affiliate. */
export async function currentRate(p: PartnerRow, s: Settings) {
  const d = programmeDefaults(s);
  const n = await enrolments30d(p.id);
  const tier = tierFor(d, n, p.tier);
  const bps = rateBps(d, { kind: "affiliate", tier: p.tier, commissionBps: p.commission_bps }, { kind: "enrolment", product: "certification", enrolments30d: n });
  const next = [...d.tiers].sort((a, b) => a.minMonthlyEnrolments - b.minMonthlyEnrolments).find((t) => t.percent > bps / 100 && t.minMonthlyEnrolments > n) ?? null;
  return { tier, bps, percent: bps / 100, enrolments30d: n, next, individual: p.commission_bps !== null && p.commission_bps !== undefined };
}

/** Href within the affiliate area, keeping an admin's ?p=. */
export const ahref = (c: Pick<AffiliateCtx, "q">, path: string, extra?: Record<string, string>) => {
  const u = new URLSearchParams(c.q.replace(/^\?/, ""));
  for (const [k, v] of Object.entries(extra ?? {})) u.set(k, v);
  const s = u.toString();
  return s ? `${path}?${s}` : path;
};
