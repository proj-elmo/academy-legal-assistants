import type { APIRoute } from "astro";
import { readBody } from "~/lib/web/http";
import { apiAffiliate, reply } from "~/components/affiliate/api";
import { run } from "~/lib/server/db";
import { audit, clean } from "~/lib/server/security";

/**
 * Affiliate settings.
 *   { section: "payout", holder, bank, last4, sortLast2 }   non-secret payout reference only
 *   { section: "payout-clear" }                               remove the payout reference
 *   { section: "consent", consent: boolean }                  "new promotional resources" emails
 *   { section: "profile", name, website, channel }            public-facing profile details
 *
 * Full bank details are never stored here: the Academy collects them securely when the first payout
 * is due. Anything that looks like a full account number, card number or email address is refused.
 */
const LONG_DIGITS = /\d[\d\s-]{5,}\d/;

export const POST: APIRoute = async (ctx) => {
  const g = await apiAffiliate(ctx, { requireActive: false });
  if (g instanceof Response) return g;
  const { partner, user } = g;
  const back = "/affiliate/settings";
  let b: Record<string, any>;
  try { b = await readBody(ctx.request); } catch { return reply(ctx, back, { ok: false, error: "Request too large", status: 413 }); }
  const section = String(b.section ?? "");
  const t = Date.now();

  if (section === "consent") {
    const on = b.consent === true || b.consent === "on" || b.consent === "1" || b.consent === "true";
    await run("UPDATE partners SET marketing_consent_at = ?, updated_at = ? WHERE id = ?", on ? t : null, t, partner.id);
    await audit(user.id, "affiliate.consent", partner.id, { on });
    return reply(ctx, back, { ok: true, message: on ? "We will email you when new promotional resources are added." : "You will no longer receive emails about new promotional resources." });
  }

  if (partner.status !== "active") return reply(ctx, back, { ok: false, error: "Your affiliate account is not active", status: 403 });

  if (section === "payout") {
    const holder = clean(b.holder, 80);
    const bank = clean(b.bank, 80);
    const last4 = clean(b.last4, 8).replace(/\s/g, "");
    const sortLast2 = clean(b.sortLast2, 4).replace(/\s/g, "");
    const errors: string[] = [];
    if (holder.length < 2) errors.push("Enter the account holder's name");
    if (bank.length < 2) errors.push("Enter the bank's name");
    if (!/^\d{4}$/.test(last4)) errors.push("Enter only the last 4 digits of the account number");
    if (!/^\d{2}$/.test(sortLast2)) errors.push("Enter only the last 2 digits of the sort code");
    if ([holder, bank].some((x) => LONG_DIGITS.test(x) || x.includes("@"))) errors.push("Do not enter account numbers, card numbers or email addresses in the name fields");
    if (errors.length) return reply(ctx, back, { ok: false, error: errors.join(". ") + "." });
    const details = { holder, bank, accountLast4: last4, sortCodeLast2: sortLast2, updatedAt: t };
    await run("UPDATE partners SET payout_method = 'manual-bank', payout_details_json = ?, updated_at = ? WHERE id = ?", JSON.stringify(details), t, partner.id);
    await audit(user.id, "affiliate.payout_details", partner.id, { bank, accountLast4: last4 });
    return reply(ctx, back, { ok: true, message: "Payout reference saved. The Academy will contact you securely for full bank details before your first payout." });
  }

  if (section === "payout-clear") {
    await run("UPDATE partners SET payout_method = 'none', payout_details_json = NULL, updated_at = ? WHERE id = ?", t, partner.id);
    await audit(user.id, "affiliate.payout_details_cleared", partner.id);
    return reply(ctx, back, { ok: true, message: "Payout reference removed. Approved commission is held until you add it again." });
  }

  if (section === "profile") {
    const name = clean(b.name, 80);
    const website = clean(b.website, 200);
    const channel = clean(b.channel, 120);
    if (name.length < 2 || /https?:|www\./i.test(name)) return reply(ctx, back, { ok: false, error: "Enter your name (without a web address)" });
    if (website && !/^https?:\/\/[^\s/]+\.[^\s]+$/i.test(website)) return reply(ctx, back, { ok: false, error: "Enter the website as a full address starting with https://" });
    await run("UPDATE partners SET name = ?, website = ?, channel = ?, updated_at = ? WHERE id = ?", name, website || null, channel || null, t, partner.id);
    await audit(user.id, "affiliate.profile", partner.id, { name, website, channel });
    return reply(ctx, back, { ok: true, message: "Profile updated." });
  }

  return reply(ctx, back, { ok: false, error: "Unknown section" });
};
