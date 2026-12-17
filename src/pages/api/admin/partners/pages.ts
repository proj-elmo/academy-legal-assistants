import type { APIRoute } from "astro";
import { apiAdmin, readBody } from "~/lib/web/http";
import { first, run } from "~/lib/server/db";
import { audit } from "~/lib/server/security";
import { backTo, Invalid, str } from "~/lib/server/admin";
import { getPartner, slugify, uniqueSlug } from "~/lib/server/partners";
import { DEFAULT_PAGE, normaliseConfig, pageConfig, savePage, type PageStatus, type PartnerPageRow } from "~/lib/server/partner-pages";

const STATUSES: PageStatus[] = ["draft", "preview", "published", "archived"];

/** Co-branded landing page editor (create, save, change status, rotate the preview link). */
export const POST: APIRoute = async (ctx) => {
  const me = apiAdmin(ctx);
  if (me instanceof Response) return me;
  const b = await readBody(ctx.request);
  const back = "/admin/partners/pages";
  try {
    if (b.action === "create") {
      const p = await getPartner(String(b.partner ?? ""));
      if (!p || p.kind !== "organisation") throw new Invalid("Choose an organisation.");
      const slug = await uniqueSlug(str(b.slug, "Slug", 60) || p.slug || p.name, "partner_pages");
      const config = { ...DEFAULT_PAGE, orgName: p.name, campaign: "landing-page", seo: { title: `${p.name} and the Academy of Legal Assistants`, description: `Professional development for legal assistants, in partnership with ${p.name}.`.slice(0, 160) } };
      const id = await savePage({ partnerId: p.id, slug, status: "draft", config }, me.id);
      b._back = `/admin/partners/pages/${id}`;
      return backTo(ctx, b, `Draft page created at /partners/${slug}. Edit the copy, then preview and publish.`, "ok", back);
    }
    const row = await first<PartnerPageRow>("SELECT * FROM partner_pages WHERE id = ?", String(b.id ?? ""));
    if (!row) throw new Invalid("Page not found.");
    const here = `/admin/partners/pages/${row.id}`;
    b._back = here;
    if (b.action === "status") {
      const status = String(b.status) as PageStatus;
      if (!STATUSES.includes(status)) throw new Invalid("Unknown status.");
      if (status === "published") {
        const p = await getPartner(row.partner_id);
        if (!p || p.status !== "active") throw new Invalid("The organisation is not active yet, so the page cannot be published. Use preview status meanwhile.");
        const v = normaliseConfig(pageConfig(row) as never);
        if (!v.ok) throw new Invalid(`Fix before publishing: ${v.errors.join(" ")}`);
      }
      await savePage({ id: row.id, partnerId: row.partner_id, slug: row.slug, status, config: pageConfig(row) }, me.id);
      return backTo(ctx, b, `Page ${status === "published" ? "published" : `set to ${status}`}.`, "ok");
    }
    if (b.action === "rotate-preview") {
      const token = crypto.getRandomValues(new Uint8Array(12)).reduce((a, x) => a + x.toString(16).padStart(2, "0"), "");
      await run("UPDATE partner_pages SET preview_token = ?, updated_at = ? WHERE id = ?", token, Date.now(), row.id);
      await audit(me.id, "partner_page.preview_rotated", row.id, undefined, ctx.request);
      return backTo(ctx, b, "Preview link replaced; the old link no longer works.", "ok");
    }
    if (b.action === "save") {
      const slug = slugify(str(b.slug, "Slug", 60, true));
      if (slug.length < 2) throw new Invalid("Slug must be at least two characters.");
      if (slug !== row.slug && (await first("SELECT 1 FROM partner_pages WHERE slug = ? AND id != ?", slug, row.id))) throw new Invalid(`/partners/${slug} is already used by another page.`);
      const status = STATUSES.includes(String(b.status) as PageStatus) ? (String(b.status) as PageStatus) : row.status;
      const products = ([] as unknown[]).concat(b.products ?? []).map(String);
      const input = {
        orgName: b.orgName, logo: b.logo || null, accent: b.accent || null, eyebrow: b.eyebrow, headline: b.headline, intro: b.intro, offer: b.offer,
        products, promoCode: b.promoCode || null, showDemo: b.showDemo === "on",
        primaryCta: { label: b.cta1_label, href: b.cta1_href },
        secondaryCta: b.cta2_label || b.cta2_href ? { label: b.cta2_label, href: b.cta2_href } : null,
        campaign: b.campaign || null,
        seo: { title: b.seo_title, description: b.seo_description, noindex: b.seo_noindex === "on" },
      };
      const v = normaliseConfig(input as never);
      if (!v.ok) throw new Invalid(v.errors.join(" "));
      if (input.accent && !v.config.accent) throw new Invalid("Accent colour must be a hex value such as #2A4A3D.");
      if (!v.config.products.length) throw new Invalid("Feature at least one product.");
      if (v.config.promoCode && !(await first("SELECT 1 FROM discount_codes WHERE code = ? COLLATE NOCASE AND partner_id = ? AND active = 1", v.config.promoCode, row.partner_id))) {
        throw new Invalid(`Promo code ${v.config.promoCode} is not an active code issued to this organisation. Issue it from the organisation's page first.`);
      }
      if (status === "published") {
        const p = await getPartner(row.partner_id);
        if (!p || p.status !== "active") throw new Invalid("The organisation is not active yet, so the page cannot be published. Save as preview instead.");
      }
      await savePage({ id: row.id, partnerId: row.partner_id, slug, status, config: v.config }, me.id);
      return backTo(ctx, b, `Page saved (${status}).`, "ok");
    }
    throw new Invalid("Unknown action.");
  } catch (e) {
    return backTo(ctx, b, e instanceof Error ? e.message : "Failed.", "bad", back);
  }
};
