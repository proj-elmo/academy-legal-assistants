/**
 * First-party referral attribution.
 *
 * - A referral link is /r/<CODE>?to=<path>&c=<campaign> (or any page with ?ref=CODE&c=...). Every click is
 *   counted without personal data. A referral is only *remembered* in the browser when the visitor has
 *   accepted analytics cookies (the consent banner says so); a signed-in account is linked server-side.
 * - Without consent, a referral still counts when the visitor uses the partner's promotional code, arrives
 *   through a co-branded partner page and registers in that visit (the ref travels in the URL), or is
 *   signed in when they click.
 * - No fingerprinting: the only browser identifier is the consented first-party cookie.
 * - The referral is locked to an order when its first payment is collected (commissions.ts).
 */
import type { AstroCookies } from "astro";
import { all, first, run } from "./db";
import { getEnv, isProduction } from "./env";
import { hmacHex, newId, randomToken } from "./crypto";
import { clientIp } from "./security";
import { getSettings } from "./settings";
import { londonDay } from "./time";
import { effectiveTerms, getPartner, isMember, partnerByCode, raiseFlag, type PartnerRow } from "./partners";
import { DAY_MS, chooseAttribution, cleanCampaign, safeDestination, type Touch } from "../engine/commission";

export const REF_COOKIE = "ala_ref";

export interface AttributionRow {
  id: string; partner_id: string; campaign: string | null; link_id: string | null; source: string; visitor: string | null; user_id: string | null;
  touched_at: number; expires_at: number; created_at: number;
}

const usable = (p: PartnerRow | null): p is PartnerRow => !!p && p.status === "active";

async function dailyIpHash(request: Request) {
  return (await hmacHex((getEnv().ANALYTICS_SALT || "ala") + ":ref:" + londonDay(), clientIp(request))).slice(0, 24);
}

/**
 * Handle a referral arrival. Records the click, applies proportionate abuse checks and, where permitted,
 * remembers the referral (cookie with consent; account link when signed in). Returns the safe destination.
 */
export async function recordReferral(o: {
  request: Request; cookies: AstroCookies; code: string; destination?: string | null; campaign?: string | null; linkId?: string | null;
  consent: string | null; visitor: string; userId?: string | null; source?: "link" | "partner-page";
  /** false when the click was already counted (e.g. remembering a referral after consent is given). */
  countClick?: boolean;
}) {
  const dest = safeDestination(o.destination);
  const partner = await partnerByCode(o.code);
  if (!usable(partner)) return { destination: dest, partner: null };
  const campaign = cleanCampaign(o.campaign);
  let linkId: string | null = null;
  if (o.linkId) {
    const l = await first<{ id: string; partner_id: string; archived: number }>("SELECT id, partner_id, archived FROM referral_links WHERE id = ?", o.linkId);
    if (l && l.partner_id === partner.id && !l.archived) linkId = l.id;
  }
  const ipH = await dailyIpHash(o.request);
  const t = Date.now();
  const referrer = o.request.headers.get("referer");
  let referrerHost: string | null = null;
  try { referrerHost = referrer ? new URL(referrer).hostname.slice(0, 120) : null; } catch { /* ignore */ }

  // Cookie stuffing and artificial traffic: many clicks from one network in an hour, or an existing
  // referral being overwritten repeatedly. Suspicious clicks are counted but never attributed.
  const burst = await first<{ n: number }>("SELECT COUNT(*) AS n FROM referral_clicks WHERE ip_hash = ? AND created_at > ?", ipH, t - 3_600_000);
  const suspicious = (burst?.n ?? 0) >= 30 || /bot|crawl|spider|headless|python|curl|wget/i.test(o.request.headers.get("user-agent") ?? "");
  if (o.countClick !== false) await run(
    "INSERT INTO referral_clicks (id, partner_id, link_id, campaign, destination, visitor, ip_hash, referrer_host, suspicious, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    newId("clk_"), partner.id, linkId, campaign, dest, o.visitor, ipH, referrerHost, suspicious ? 1 : 0, t,
  );
  if ((burst?.n ?? 0) === 30) await raiseFlag(partner.id, "click-burst", "warning", { clicksLastHour: burst!.n + 1 });
  if (o.countClick !== false && !suspicious) {
    const n = await first<{ n: number }>("SELECT COUNT(*) AS n FROM referral_clicks WHERE partner_id = ? AND suspicious = 0", partner.id);
    if (n?.n === 1 && partner.kind === "affiliate") {
      const { sendEmail } = await import("./email");
      const { appUrl } = await import("./env");
      await sendEmail("affiliate-first-referral", partner.contact_email, { name: partner.name, url: appUrl("/affiliate/performance") }, null);
    }
  }
  if (suspicious) return { destination: dest, partner };

  // Self-referral: a partner's own team clicking their links is never attributed.
  if (o.userId && (await isMember(partner.id, o.userId))) return { destination: dest, partner };

  const { attributionDays } = await effectiveTerms(partner);
  const expires = t + attributionDays * DAY_MS;
  const remember = o.consent === "analytics";
  if (!remember && !o.userId) return { destination: dest, partner };

  // Reuse this browser's attribution for the same partner and campaign rather than piling up rows.
  const existingId = o.cookies.get(REF_COOKIE)?.value;
  const existing = existingId ? await first<AttributionRow>("SELECT * FROM attributions WHERE id = ?", existingId) : null;
  let id: string;
  if (existing && existing.partner_id === partner.id && existing.campaign === campaign && existing.expires_at > t) {
    id = existing.id;
    await run("UPDATE attributions SET touched_at = ?, expires_at = ?, user_id = COALESCE(user_id, ?), link_id = COALESCE(?, link_id) WHERE id = ?", t, expires, o.userId ?? null, linkId, id);
  } else {
    id = newId("att_");
    await run(
      "INSERT INTO attributions (id, partner_id, campaign, link_id, source, visitor, user_id, touched_at, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      id, partner.id, campaign, linkId, o.source ?? "link", remember ? o.visitor : null, o.userId ?? null, t, expires, t,
    );
    if (existing && existing.partner_id !== partner.id && t - existing.touched_at < 600_000) {
      await raiseFlag(partner.id, "rapid-overwrite", "info", { previousPartner: existing.partner_id, secondsApart: Math.round((t - existing.touched_at) / 1000) });
    }
  }
  if (remember) o.cookies.set(REF_COOKIE, id, { path: "/", httpOnly: true, sameSite: "lax", secure: isProduction(), maxAge: attributionDays * 86_400 });
  return { destination: dest, partner, attributionId: id };
}

/** The live attribution held in this browser, if any. */
export async function browserAttribution(cookies: AstroCookies): Promise<AttributionRow | null> {
  const id = cookies.get(REF_COOKIE)?.value;
  if (!id || id.length > 40) return null;
  const a = await first<AttributionRow>("SELECT * FROM attributions WHERE id = ? AND expires_at > ?", id, Date.now());
  return a;
}

/** The attribution to credit a funnel step to: this browser's, else the account's latest live one. */
async function currentAttribution(cookies: AstroCookies | null, userId?: string | null) {
  const b = cookies ? await browserAttribution(cookies) : null;
  if (b) return b;
  if (!userId) return null;
  return first<AttributionRow>("SELECT * FROM attributions WHERE user_id = ? AND expires_at > ? ORDER BY touched_at DESC LIMIT 1", userId, Date.now());
}

/** Record a referred visitor's funnel step once per referral (free lesson start/complete, register, purchase). */
export async function noteReferralEvent(cookies: AstroCookies | null, event: "free_lesson_start" | "free_lesson_complete" | "register" | "purchase", userId?: string | null, product?: string | null) {
  try {
    const a = await currentAttribution(cookies, userId);
    if (!a) return;
    await run(
      "INSERT OR IGNORE INTO attribution_events (id, attribution_id, partner_id, campaign, event, product, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      newId("aev_"), a.id, a.partner_id, a.campaign, event, product ?? null, Date.now(),
    );
  } catch { /* attribution must never break a request */ }
}

/**
 * After sign-in or registration: link this browser's referral to the account and, for new accounts,
 * count the registration. Also honours a ?ref carried through the URL (partner pages, without cookies).
 */
export async function claimReferral(cookies: AstroCookies, userId: string, created: boolean) {
  try {
    const a = await browserAttribution(cookies);
    if (a && !a.user_id) {
      const p = await getPartner(a.partner_id);
      if (p && !(await isMember(p.id, userId))) await run("UPDATE attributions SET user_id = ? WHERE id = ? AND user_id IS NULL", userId, a.id);
    }
    if (created) await noteReferralEvent(cookies, "register", userId);
  } catch { /* never block sign-in */ }
}

/** Link a referral carried in a form (e.g. registration from a partner page) to an account, without a cookie. */
export async function attachReferralToUser(code: string, campaign: string | null, userId: string, source: "link" | "partner-page" = "partner-page") {
  const p = await partnerByCode(code);
  if (!usable(p) || (await isMember(p.id, userId))) return null;
  const { attributionDays } = await effectiveTerms(p);
  const t = Date.now();
  const id = newId("att_");
  await run(
    "INSERT INTO attributions (id, partner_id, campaign, link_id, source, visitor, user_id, touched_at, expires_at, created_at) VALUES (?, ?, ?, NULL, ?, NULL, ?, ?, ?, ?)",
    id, p.id, cleanCampaign(campaign), source, userId, t, t + attributionDays * DAY_MS, t,
  );
  return id;
}

/**
 * Resolve the referral for an order at the moment its first payment is collected. Considers the account's
 * live referrals and the promotional code used, applies the configured model and blocks self-referral.
 */
export async function resolveOrderReferral(userId: string, discountCode: string | null, at = Date.now()) {
  const s = await getSettings();
  const rows = await all<AttributionRow>("SELECT * FROM attributions WHERE user_id = ? AND expires_at > ? ORDER BY touched_at", userId, at);
  const touches: Touch[] = [];
  for (const r of rows) {
    const p = await getPartner(r.partner_id);
    if (!usable(p)) continue;
    const { attributionDays } = await effectiveTerms(p);
    if (r.touched_at < at - attributionDays * DAY_MS) continue;
    touches.push({ partnerId: r.partner_id, at: r.touched_at, source: r.source as Touch["source"], attributionId: r.id, campaign: r.campaign });
  }
  let codeTouch: Touch | null = null;
  if (discountCode) {
    const d = await first<{ partner_id: string | null }>("SELECT partner_id FROM discount_codes WHERE code = ? COLLATE NOCASE", discountCode);
    const p = d?.partner_id ? await getPartner(d.partner_id) : null;
    if (usable(p)) codeTouch = { partnerId: p.id, at, source: "code", attributionId: null, campaign: `code-${discountCode.toLowerCase()}` };
  }
  const chosen = chooseAttribution(touches, { now: at, windowDays: 3650, model: s.affiliates.attributionModel, codeTakesPrecedence: s.affiliates.codeTakesPrecedence, codeTouch });
  if (!chosen) return null;
  const self = await isMember(chosen.partnerId, userId);
  return { touch: chosen, selfReferral: self };
}

/** Destination path for a referral link, with the ref and campaign carried for consent-free attribution on registration. */
export function referralUrl(origin: string, code: string, destination: string, campaign?: string | null, linkId?: string | null) {
  const u = new URL(`/r/${encodeURIComponent(code)}`, origin);
  if (destination && destination !== "/") u.searchParams.set("to", safeDestination(destination));
  if (campaign) u.searchParams.set("c", cleanCampaign(campaign) ?? "");
  if (linkId) u.searchParams.set("l", linkId);
  return u.toString();
}

/** Opaque short id helper for tokens shown in URLs. */
export const shortToken = () => randomToken(9);
