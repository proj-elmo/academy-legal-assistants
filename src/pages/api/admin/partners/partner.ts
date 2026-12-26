import type { APIRoute } from "astro";
import { apiAdmin, readBody } from "~/lib/web/http";
import { all, first, run } from "~/lib/server/db";
import { audit, isValidEmail } from "~/lib/server/security";
import { newId } from "~/lib/server/crypto";
import { appUrl } from "~/lib/server/env";
import { sendEmail } from "~/lib/server/email";
import { getSettings } from "~/lib/server/settings";
import { backTo, Invalid, intIn, poundsToPence, str, londonMidnight } from "~/lib/server/admin";
import { addDaysToDay, fmtDate } from "~/lib/server/time";
import { ORG_TYPES, createOrganisation, getPartner, invite, partnerTerms, setStatus, ROLE_PERMISSIONS, type PartnerRole, type PartnerStatus } from "~/lib/server/partners";
import { manualAdjustment } from "~/lib/server/commissions";
import { issuePartnerCode, parseTerms, percentIn } from "~/lib/server/admin-partners";

const STATUSES: PartnerStatus[] = ["pending", "active", "suspended", "rejected", "closed"];
const NEEDS_REASON: PartnerStatus[] = ["suspended", "rejected", "closed"];
const ROLES = Object.keys(ROLE_PERMISSIONS) as PartnerRole[];
const HEX = /^#[0-9a-f]{6}$/i;

const day = (v: unknown, label: string, end = false) => {
  const s = String(v ?? "").trim();
  if (!s) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new Invalid(`${label} must be a date.`);
  return end ? londonMidnight(addDaysToDay(s, 1)) - 1 : londonMidnight(s);
};

/**
 * Administrator actions on one affiliate or organisation account. Form posts; every action is audited.
 * Money and status actions require a reason where the effect is adverse or financial.
 */
export const POST: APIRoute = async (ctx) => {
  const me = apiAdmin(ctx);
  if (me instanceof Response) return me;
  const b = await readBody(ctx.request);
  const id = String(b.id ?? "");
  const action = String(b.action ?? "");
  const req = ctx.request;
  try {
    if (action === "create-organisation") {
      const name = str(b.name, "Organisation name", 120, true);
      const email = str(b.email, "Administrator email", 160, true).toLowerCase();
      if (!isValidEmail(email)) throw new Invalid("Enter a valid administrator email address.");
      const contactName = str(b.contactName, "Contact name", 80, true);
      const orgType = ORG_TYPES.some((o) => o.id === b.orgType) ? String(b.orgType) : null;
      let website = str(b.website, "Website", 200) || null;
      if (website && !/^https?:\/\//i.test(website)) website = "https://" + website;
      const enquiryId = str(b.enquiryId, "Enquiry", 60) || null;
      if (enquiryId && !(await first("SELECT 1 FROM partner_enquiries WHERE id = ?", enquiryId))) throw new Invalid("Enquiry not found.");
      if (await first("SELECT 1 FROM partners WHERE kind = 'organisation' AND contact_email = ?", email)) throw new Invalid("An organisation with this administrator email already exists.");
      const orgId = await createOrganisation({ name, email, contactName, orgType, website, enquiryId }, me.id);
      b._back = `/admin/partners/organisations/${orgId}`;
      return backTo(ctx, b, `${name} created. An invitation was sent to ${email}; the account activates when they accept it.`, "ok");
    }

    const p = await getPartner(id);
    if (!p) throw new Invalid("Partner not found.");
    const base = p.kind === "affiliate" ? `/admin/partners/affiliates/${p.id}` : `/admin/partners/organisations/${p.id}`;
    if (typeof b._back !== "string" || !b._back.startsWith("/admin")) b._back = base;
    const s = await getSettings();

    switch (action) {
      case "status": {
        const status = String(b.status) as PartnerStatus;
        if (!STATUSES.includes(status)) throw new Invalid("Unknown status.");
        const reason = str(b.reason, "Reason", 500);
        if (NEEDS_REASON.includes(status) && reason.length < 5) throw new Invalid("Give a reason (it is recorded and, for suspensions, sent to the partner).");
        if (status === p.status) throw new Invalid(`The account is already ${status}.`);
        await setStatus(p.id, status, me.id, reason || (status === "active" ? "Approved by an administrator." : undefined));
        if (status === "active" && p.kind === "affiliate") await run("UPDATE partner_flags SET status = 'actioned', resolved_by = ?, resolved_at = ? WHERE partner_id = ? AND kind = 'application-review' AND status = 'open'", me.id, Date.now(), p.id);
        return backTo(ctx, b, `${p.name} is now ${status}.`, "ok");
      }
      case "rate": {
        const raw = String(b.percent ?? "").trim();
        let bps: number | null = null;
        if (raw) {
          const pc = percentIn(raw, "Commission rate", 0, 100);
          bps = Math.min(Math.round(pc * 100), Math.round(s.affiliates.maxPercent * 100));
        }
        const reason = str(b.reason, "Reason", 300);
        if (reason.length < 5) throw new Invalid("Give a reason for the rate change.");
        await run("UPDATE partners SET commission_bps = ?, updated_at = ? WHERE id = ?", bps, Date.now(), p.id);
        await audit(me.id, "partner.rate", p.id, { from: p.commission_bps, to: bps, reason }, req);
        const clamped = raw && bps !== Math.round(Number(raw) * 100);
        return backTo(ctx, b, bps === null ? "Individual rate removed: the tier rate applies." : `Individual rate set to ${bps / 100}%${clamped ? ` (clamped to the programme maximum of ${s.affiliates.maxPercent}%)` : ""}. It applies to new orders only.`, clamped ? "info" : "ok");
      }
      case "tier": {
        const tier = String(b.tier ?? "");
        if (tier && !s.affiliates.tiers.some((t) => t.id === tier)) throw new Invalid("Unknown tier.");
        await run("UPDATE partners SET tier = ?, updated_at = ? WHERE id = ?", tier || null, Date.now(), p.id);
        await audit(me.id, "partner.tier", p.id, { from: p.tier, to: tier || null }, req);
        return backTo(ctx, b, tier ? `Tier assigned: ${s.affiliates.tiers.find((t) => t.id === tier)?.name}. The higher of the assigned and earned tier applies.` : "Assigned tier removed: the earned tier applies.", "ok");
      }
      case "issue-code": {
        if (p.status !== "active") throw new Invalid("Codes can only be issued to active accounts.");
        const code = await issuePartnerCode(p, b, me.id, s.affiliates.allowedCodePercents, req);
        return backTo(ctx, b, `Code ${code} issued and tied to ${p.name}. Purchases using it are attributed to this partner.`, "ok");
      }
      case "code-toggle": {
        const code = String(b.code ?? "");
        const c = await first<{ code: string; active: number }>("SELECT code, active FROM discount_codes WHERE code = ? AND partner_id = ?", code, p.id);
        if (!c) throw new Invalid("Code not found for this partner.");
        await run("UPDATE discount_codes SET active = ? WHERE code = ?", c.active ? 0 : 1, c.code);
        await audit(me.id, c.active ? "partner.code_deactivated" : "partner.code_activated", p.id, { code: c.code }, req);
        return backTo(ctx, b, `Code ${c.code} ${c.active ? "deactivated" : "reactivated"}.`, "ok");
      }
      case "adjust": {
        const raw = String(b.amount ?? "").trim();
        const neg = raw.startsWith("-");
        const pence = poundsToPence(raw.replace(/^[-+]/, ""), "Adjustment amount", 0, 10_000) * (neg ? -1 : 1);
        if (!pence) throw new Invalid("Enter a non-zero amount.");
        const note = str(b.note, "Reason", 300, true);
        if (note.length < 5) throw new Invalid("Give a reason for the adjustment.");
        await manualAdjustment(p.id, pence, note, me.id);
        return backTo(ctx, b, `Manual adjustment of ${neg ? "−" : ""}£${(Math.abs(pence) / 100).toFixed(2)} recorded as approved.`, "ok");
      }
      case "details": {
        const name = str(b.name, "Name", 120, true);
        const email = str(b.contact_email, "Contact email", 160, true).toLowerCase();
        if (!isValidEmail(email)) throw new Invalid("Enter a valid contact email.");
        let website = str(b.website, "Website", 200) || null;
        if (website && !/^https?:\/\//i.test(website)) website = "https://" + website;
        const orgType = p.kind === "organisation" ? (ORG_TYPES.some((o) => o.id === b.org_type) ? String(b.org_type) : p.org_type) : p.org_type;
        await run("UPDATE partners SET name = ?, contact_email = ?, website = ?, org_type = ?, updated_at = ? WHERE id = ?", name, email, website, orgType, Date.now(), p.id);
        await audit(me.id, "partner.details", p.id, { name, website, orgType }, req);
        return backTo(ctx, b, "Details saved.", "ok");
      }
      case "terms": {
        if (p.kind !== "organisation") throw new Invalid("Commercial terms apply to organisations; affiliates use the programme terms, tiers and individual rates.");
        const before = partnerTerms(p);
        const { terms, summary } = parseTerms(b, before);
        const effective = str(b.effective, "Effective date", 10) || new Date().toISOString().slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(effective)) throw new Invalid("Effective date must be a date.");
        if (!summary.length) return backTo(ctx, b, "No changes to the terms.", "info");
        await run("UPDATE partners SET terms_json = ?, updated_at = ? WHERE id = ?", JSON.stringify(terms), Date.now(), p.id);
        await audit(me.id, "partner.terms", p.id, { before, after: terms, summary, effective }, req);
        const notify = b.notify === "on" || b.notify === "1";
        if (notify) {
          await sendEmail("partner-terms-changed", p.contact_email, { name: p.name, summary: summary.join("; "), effective: fmtDate(londonMidnight(effective)), url: appUrl(`/partner/${p.id}`) }, null);
        }
        return backTo(ctx, b, `Terms updated (${summary.length} change${summary.length === 1 ? "" : "s"})${notify ? "; the partner has been emailed" : ""}. Existing commission is unaffected.`, "ok");
      }
      case "agreement-create": {
        const title = str(b.title, "Title", 160, true);
        const reference = str(b.reference, "Reference", 80) || null;
        const starts = day(b.starts, "Start date"), ends = day(b.ends, "End date", true);
        if (starts && ends && ends <= starts) throw new Invalid("The end date must be after the start date.");
        const status = ["draft", "active", "ended"].includes(String(b.status)) ? String(b.status) : "draft";
        const snapshot = b.snapshot === "on" ? p.terms_json ?? "{}" : null;
        const aid = newId("agr_");
        await run("INSERT INTO partner_agreements (id, partner_id, title, reference, starts_at, ends_at, terms_json, status, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", aid, p.id, title, reference, starts, ends, snapshot, status, me.id, Date.now());
        await audit(me.id, "partner.agreement_create", p.id, { agreement: aid, title, reference, status }, req);
        return backTo(ctx, b, `Agreement "${title}" recorded.`, "ok");
      }
      case "agreement-status": {
        const status = String(b.status);
        if (!["draft", "active", "ended"].includes(status)) throw new Invalid("Unknown agreement status.");
        const r = await run("UPDATE partner_agreements SET status = ? WHERE id = ? AND partner_id = ?", status, String(b.agreement ?? ""), p.id);
        if (!r.meta.changes) throw new Invalid("Agreement not found.");
        await audit(me.id, "partner.agreement_status", p.id, { agreement: b.agreement, status }, req);
        return backTo(ctx, b, `Agreement marked ${status}.`, "ok");
      }
      case "branding": {
        const sub = String(b.sub ?? "save");
        if (sub === "revoke") {
          await run("UPDATE partners SET branding_approved_at = NULL, updated_at = ? WHERE id = ?", Date.now(), p.id);
          await audit(me.id, "partner.branding_revoked", p.id, undefined, req);
          return backTo(ctx, b, "Branding approval withdrawn. Co-branded pages now show the Academy identity with the partner name in text.", "ok");
        }
        const logo = str(b.logo, "Logo", 200);
        if (logo && (!/^\/[A-Za-z0-9/_.-]+$/.test(logo) || logo.startsWith("//") || logo.includes(".."))) throw new Invalid("Logo must be a same-site path, for example /partner-assets/x.svg.");
        const accent = str(b.accent, "Accent colour", 7);
        if (accent && !HEX.test(accent)) throw new Invalid("Accent colour must be a hex value such as #2A4A3D.");
        const branding = { logo: logo || null, accent: accent || null };
        const approve = sub === "approve";
        const changed = JSON.stringify(branding) !== (p.branding_json ?? "");
        await run(
          "UPDATE partners SET branding_json = ?, branding_approved_at = CASE WHEN ? THEN ? WHEN ? THEN NULL ELSE branding_approved_at END, updated_at = ? WHERE id = ?",
          JSON.stringify(branding), approve ? 1 : 0, Date.now(), changed && !approve ? 1 : 0, Date.now(), p.id,
        );
        await audit(me.id, approve ? "partner.branding_approved" : "partner.branding_saved", p.id, branding, req);
        return backTo(ctx, b, approve ? "Branding approved: the logo and accent colour now appear on this organisation's co-branded pages." : changed ? "Branding saved. It is not shown until approved." : "Branding saved.", "ok");
      }
      case "invite": {
        const email = str(b.email, "Email", 160, true).toLowerCase();
        if (!isValidEmail(email)) throw new Invalid("Enter a valid email address.");
        const role = String(b.role) as PartnerRole;
        if (!ROLES.includes(role)) throw new Invalid("Unknown role.");
        await invite(p.id, email, role, me.id, str(b.name, "Name", 80) || undefined);
        return backTo(ctx, b, `Invitation sent to ${email} as ${role}.`, "ok");
      }
      case "member-role": {
        const role = String(b.role) as PartnerRole;
        if (!ROLES.includes(role)) throw new Invalid("Unknown role.");
        const user = String(b.user ?? "");
        const prev = await first<{ role: string }>("SELECT role FROM partner_members WHERE partner_id = ? AND user_id = ?", p.id, user);
        if (!prev) throw new Invalid("Member not found.");
        if (prev.role === "owner" && role !== "owner") {
          const owners = await all("SELECT 1 FROM partner_members WHERE partner_id = ? AND role = 'owner'", p.id);
          if (owners.length <= 1) throw new Invalid("An account needs at least one owner. Make someone else owner first.");
        }
        await run("UPDATE partner_members SET role = ? WHERE partner_id = ? AND user_id = ?", role, p.id, user);
        await audit(me.id, "partner.member_role", p.id, { user, from: prev.role, to: role }, req);
        return backTo(ctx, b, `Role changed to ${role}.`, "ok");
      }
      case "member-remove": {
        const user = String(b.user ?? "");
        const prev = await first<{ role: string }>("SELECT role FROM partner_members WHERE partner_id = ? AND user_id = ?", p.id, user);
        if (!prev) throw new Invalid("Member not found.");
        if (prev.role === "owner" && (await all("SELECT 1 FROM partner_members WHERE partner_id = ? AND role = 'owner'", p.id)).length <= 1) throw new Invalid("You cannot remove the only owner.");
        await run("DELETE FROM partner_members WHERE partner_id = ? AND user_id = ?", p.id, user);
        await audit(me.id, "partner.member_remove", p.id, { user, role: prev.role }, req);
        return backTo(ctx, b, "Member removed. Their learner account is unaffected.", "ok");
      }
      case "invite-revoke": {
        const r = await run("UPDATE partner_invites SET expires_at = ? WHERE id = ? AND partner_id = ? AND accepted_at IS NULL", Date.now() - 1, String(b.invite ?? ""), p.id);
        if (!r.meta.changes) throw new Invalid("Invitation not found or already accepted.");
        await audit(me.id, "partner.invite_revoke", p.id, { invite: b.invite }, req);
        return backTo(ctx, b, "Invitation withdrawn.", "ok");
      }
      case "pool-create": {
        if (p.kind !== "organisation") throw new Invalid("Licence pools are for organisations.");
        const product = b.product === "complete" ? "complete" : "certification";
        const seats = intIn(b.seats, "Seats", 1, 100_000);
        const complimentary = b.complimentary === "on" ? 1 : 0;
        const price = complimentary ? 0 : poundsToPence(b.price || "0", "Price per seat", 0, 5000);
        const expires = day(b.expires, "Expiry", true);
        const ref = str(b.agreement_ref, "Agreement reference", 80) || null;
        const pid = newId("lpl_");
        await run(
          "INSERT INTO licence_pools (id, partner_id, product, seats, price_pence, complimentary, status, expires_at, share_progress, agreement_ref, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)",
          pid, p.id, product, seats, price, complimentary, expires, b.share_progress === "on" ? 1 : 0, ref, me.id, Date.now(),
        );
        await audit(me.id, "partner.pool_create", p.id, { pool: pid, product, seats, pricePence: price, complimentary, expires, ref }, req);
        return backTo(ctx, b, `Licence pool of ${seats} ${product} seat${seats === 1 ? "" : "s"} created. Seats are invoiced outside checkout.`, "ok");
      }
      case "pool-status": {
        const status = String(b.status);
        if (!["active", "suspended", "expired"].includes(status)) throw new Invalid("Unknown pool status.");
        const reason = str(b.reason, "Reason", 300);
        if (status !== "active" && reason.length < 5) throw new Invalid("Give a reason for suspending or expiring the pool.");
        const r = await run("UPDATE licence_pools SET status = ? WHERE id = ? AND partner_id = ?", status, String(b.pool ?? ""), p.id);
        if (!r.meta.changes) throw new Invalid("Pool not found.");
        await audit(me.id, "partner.pool_status", p.id, { pool: b.pool, status, reason }, req);
        return backTo(ctx, b, `Pool ${status === "active" ? "reactivated" : status}.`, "ok");
      }
      default:
        throw new Invalid("Unknown action.");
    }
  } catch (e) {
    return backTo(ctx, b, e instanceof Error ? e.message : "Failed.", "bad", "/admin/partners");
  }
};
