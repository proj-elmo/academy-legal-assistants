/**
 * Co-branded partner landing pages (/partners/<slug>): the configuration schema shared by the admin
 * editor and the public renderer. Pages are data, not code: administrators create them without a deploy.
 *
 * Partner branding is only shown once an administrator has approved it (partners.branding_approved_at);
 * until then the page uses the Academy's identity with the partner's name in text.
 */
import { first, parseJson, run } from "./db";
import { newId, randomToken } from "./crypto";
import { clean } from "./security";
import { audit } from "./security";

export type PageStatus = "draft" | "preview" | "published" | "archived";

export interface PartnerPageConfig {
  /** Display name of the organisation on the page. */
  orgName: string;
  /** Approved logo: an R2 media key or a same-site path. Ignored unless branding is approved. */
  logo?: string | null;
  /** Approved accent colour (hex). Applied sparingly (rules and the partner mark); the Academy palette stays. */
  accent?: string | null;
  eyebrow?: string;
  headline: string;
  intro: string;
  /** Partner-specific offer, e.g. "Members receive 10% off ALA Complete with code ABC10". */
  offer?: string;
  /** Products to feature: certification | complete. */
  products: ("certification" | "complete")[];
  /** An admin-issued discount code tied to this partner (shown with the offer). */
  promoCode?: string | null;
  /** Show the embedded free-lesson preview. */
  showDemo: boolean;
  primaryCta: { label: string; href: string };
  secondaryCta?: { label: string; href: string } | null;
  /** Campaign identifier recorded with referrals from this page. */
  campaign?: string | null;
  seo: { title: string; description: string; noindex?: boolean };
}

export const DEFAULT_PAGE: PartnerPageConfig = {
  orgName: "",
  eyebrow: "In partnership",
  headline: "Professional development for legal assistants",
  intro: "Members and readers can try the Academy's free lesson, then study towards ALA certification, which is assessed through graded module assessments, certification simulations set in a fictional law firm and a final examination.",
  offer: "",
  products: ["certification", "complete"],
  promoCode: null,
  showDemo: true,
  primaryCta: { label: "Try the free lesson", href: "/first-day" },
  secondaryCta: { label: "See pricing", href: "/pricing" },
  campaign: null,
  seo: { title: "", description: "" },
};

const HEX = /^#[0-9a-f]{6}$/i;
const ALLOWED_HREF = /^\/(first-day|pricing|qualification|register|curriculum|learning-experience|membership|redeem)?(\?[\w=&%-]*)?$/;

/** Validate and normalise a config from the admin editor. Unknown fields are dropped. */
export function normaliseConfig(input: Partial<PartnerPageConfig> & Record<string, unknown>): { ok: true; config: PartnerPageConfig } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  const cta = (v: any, fallback: { label: string; href: string } | null) => {
    if (!v || typeof v !== "object") return fallback;
    const href = clean(v.href, 200) || "/first-day";
    if (!ALLOWED_HREF.test(href)) errors.push(`Link "${href}" is not an allowed destination (use a page on this site such as /first-day or /pricing).`);
    return { label: clean(v.label, 40) || "Learn more", href };
  };
  const c: PartnerPageConfig = {
    orgName: clean(input.orgName, 120),
    logo: input.logo ? clean(input.logo, 200) : null,
    accent: typeof input.accent === "string" && HEX.test(input.accent) ? input.accent : null,
    eyebrow: clean(input.eyebrow ?? DEFAULT_PAGE.eyebrow, 60),
    headline: clean(input.headline, 120),
    intro: clean(input.intro, 600),
    offer: clean(input.offer, 300),
    products: (Array.isArray(input.products) ? input.products : DEFAULT_PAGE.products).filter((p): p is "certification" | "complete" => p === "certification" || p === "complete"),
    promoCode: input.promoCode ? clean(input.promoCode, 40).toUpperCase() : null,
    showDemo: input.showDemo !== false && (input.showDemo as unknown) !== "false",
    primaryCta: cta(input.primaryCta, DEFAULT_PAGE.primaryCta)!,
    secondaryCta: cta(input.secondaryCta, null),
    campaign: input.campaign ? clean(input.campaign, 40).toLowerCase().replace(/[^a-z0-9-]+/g, "-") : null,
    seo: {
      title: clean((input.seo as any)?.title, 70),
      description: clean((input.seo as any)?.description, 160),
      noindex: !!(input.seo as any)?.noindex,
    },
  };
  if (!c.orgName) errors.push("Organisation name is required.");
  if (c.headline.length < 6) errors.push("Headline is required.");
  if (c.intro.length < 20) errors.push("Introductory copy is required.");
  return errors.length ? { ok: false, errors } : { ok: true, config: c };
}

export interface PartnerPageRow { id: string; partner_id: string; slug: string; status: PageStatus; config_json: string; preview_token: string | null; published_at: number | null; created_at: number; updated_at: number }

export const pageConfig = (row: PartnerPageRow): PartnerPageConfig => ({ ...DEFAULT_PAGE, ...parseJson<Partial<PartnerPageConfig>>(row.config_json, {}) });

/** Load a page for public display: published, or any non-archived page with the right preview token. */
export async function loadPublicPage(slug: string, previewToken?: string | null) {
  const row = await first<PartnerPageRow>("SELECT * FROM partner_pages WHERE slug = ?", slug);
  if (!row || row.status === "archived") return null;
  const preview = row.status !== "published";
  if (preview && (!previewToken || previewToken !== row.preview_token)) return null;
  const partner = await first<{ id: string; code: string; status: string; branding_approved_at: number | null; name: string }>("SELECT id, code, status, branding_approved_at, name FROM partners WHERE id = ?", row.partner_id);
  if (!partner || (partner.status !== "active" && !preview)) return null;
  const config = pageConfig(row);
  const branded = !!partner.branding_approved_at;
  return { row, partner, config: branded ? config : { ...config, logo: null, accent: null }, preview, branded };
}

export async function savePage(o: { id?: string; partnerId: string; slug: string; status: PageStatus; config: PartnerPageConfig }, actorId: string) {
  const t = Date.now();
  if (o.id) {
    const prev = await first<PartnerPageRow>("SELECT * FROM partner_pages WHERE id = ?", o.id);
    if (!prev) throw new Error("Page not found");
    await run(
      "UPDATE partner_pages SET slug = ?, status = ?, config_json = ?, preview_token = COALESCE(preview_token, ?), published_at = CASE WHEN ? = 'published' THEN COALESCE(published_at, ?) ELSE published_at END, updated_at = ? WHERE id = ?",
      o.slug, o.status, JSON.stringify(o.config), randomToken(12), o.status, t, t, o.id,
    );
    await audit(actorId, "partner_page.update", o.id, { status: o.status, from: prev.status });
    return o.id;
  }
  const id = newId("ppg_");
  await run(
    "INSERT INTO partner_pages (id, partner_id, slug, status, config_json, preview_token, published_at, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    id, o.partnerId, o.slug, o.status, JSON.stringify(o.config), randomToken(12), o.status === "published" ? t : null, actorId, t, t,
  );
  await audit(actorId, "partner_page.create", id, { status: o.status });
  return id;
}
