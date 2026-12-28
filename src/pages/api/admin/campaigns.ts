import type { APIRoute } from "astro";
import { apiAdmin, readBody } from "~/lib/web/http";
import { first, run } from "~/lib/server/db";
import { audit } from "~/lib/server/security";
import { randomToken } from "~/lib/server/crypto";
import { backTo, Invalid, str } from "~/lib/server/admin";
import { campaignById, configOf, createFromTemplate, experimentOf, saveCampaign, type CampaignStatus } from "~/lib/server/campaigns";
import { HERO_VISUALS, SECTION_IDS, SLUG_RE, TEMPLATES, normaliseConfig, templateFor, normaliseExperiment, type SectionId } from "~/lib/engine/campaign";

const STATUSES: CampaignStatus[] = ["draft", "preview", "published", "archived"];
const BLOCKS = ["welcome", "programme", "directory", "learning", "pathway", "pricing"] as const;
/** Paragraphs from a textarea: separated by a blank line. */
const paras = (v: unknown) => String(v ?? "").split(/\r?\n\s*\r?\n/).map((s) => s.replace(/\s*\r?\n\s*/g, " ").trim()).filter(Boolean);
/** Rows of an indexed repeating group (name_0, name_1, ...). */
function rows(b: Record<string, unknown>, prefix: string, fields: string[]) {
  const out: Record<string, string>[] = [];
  for (let i = 0; i < 40; i++) {
    if (!fields.some((f) => `${prefix}_${f}_${i}` in b)) continue;
    const r: Record<string, string> = {};
    for (const f of fields) r[f] = String(b[`${prefix}_${f}_${i}`] ?? "").trim();
    out.push(r);
  }
  return out;
}

/** Campaign landing pages: create from a template, edit, change status, rotate the preview link. */
export const POST: APIRoute = async (ctx) => {
  const me = apiAdmin(ctx);
  if (me instanceof Response) return me;
  const b = await readBody(ctx.request);
  const back = "/admin/campaigns";
  try {
    if (b.action === "create") {
      const t = TEMPLATES[String(b.template ?? "")];
      if (!t) throw new Invalid("Choose a template.");
      const slug = str(b.slug, "Address", 60, true).toLowerCase();
      if (!SLUG_RE.test(slug)) throw new Invalid("The address may use lowercase letters, digits and dashes only.");
      if (await first("SELECT 1 FROM campaigns WHERE slug = ?", slug)) throw new Invalid(`/welcome/${slug} is already used by another campaign.`);
      const id = await createFromTemplate(String(b.template), slug, str(b.name, "Name", 100) || t.name, me.id);
      b._back = `/admin/campaigns/${id}/edit`;
      return backTo(ctx, b, `Draft created at /welcome/${slug}. Review the copy, open the preview, then publish.`, "ok", back);
    }

    const row = await campaignById(String(b.id ?? ""));
    if (!row) throw new Invalid("Campaign not found.");
    b._back = String(b._back ?? "").startsWith(`/admin/campaigns/${row.id}`) ? b._back : `/admin/campaigns/${row.id}/edit`;
    const current = { slug: row.slug, name: row.name, status: row.status as CampaignStatus, partnerId: row.partner_id, config: configOf(row), experiment: experimentOf(row) };

    if (b.action === "status") {
      const status = String(b.status) as CampaignStatus;
      if (!STATUSES.includes(status)) throw new Invalid("Unknown status.");
      await saveCampaign(row.id, { ...current, status }, me.id);
      return backTo(ctx, b, status === "published" ? `Published at /welcome/${row.slug}. It stays out of search results and the sitemap.` : `Campaign set to ${status}.`, "ok");
    }

    if (b.action === "reset-template") {
      const t = templateFor(row.template);
      if (!t) throw new Invalid("This campaign was not created from a template that still exists.");
      await saveCampaign(row.id, { ...current, config: t.config }, me.id);
      await audit(me.id, "campaign.reset_template", row.id, { template: row.template }, ctx.request);
      return backTo(ctx, b, "Copy, sections and branding reset to the latest template. Address, status, partner and experiment are unchanged.", "ok");
    }

    if (b.action === "rotate-preview") {
      await run("UPDATE campaigns SET preview_token = ?, updated_at = ? WHERE id = ?", randomToken(12), Date.now(), row.id);
      await audit(me.id, "campaign.preview_rotated", row.id, undefined, ctx.request);
      return backTo(ctx, b, "Preview link replaced; the old link no longer works.", "ok");
    }

    if (b.action === "save") {
      const slug = str(b.slug, "Address", 60, true).toLowerCase();
      if (!SLUG_RE.test(slug)) throw new Invalid("The address may use lowercase letters, digits and dashes only.");
      if (slug !== row.slug && (await first("SELECT 1 FROM campaigns WHERE slug = ? AND id != ?", slug, row.id))) throw new Invalid(`/welcome/${slug} is already used by another campaign.`);
      const status = STATUSES.includes(String(b.status) as CampaignStatus) ? (String(b.status) as CampaignStatus) : current.status;
      const partnerId = String(b.partner_id ?? "") || null;
      if (partnerId && !(await first("SELECT 1 FROM partners WHERE id = ?", partnerId))) throw new Invalid("That partner no longer exists.");

      let input: Record<string, unknown>;
      if (String(b.advanced ?? "").trim() && b.use_advanced === "on") {
        try { input = JSON.parse(String(b.advanced)); } catch { throw new Invalid("The advanced configuration is not valid JSON."); }
      } else {
        const order = SECTION_IDS.map((id, i) => ({ id, pos: Number(b[`pos_${id}`] ?? i + 1), visible: b[`vis_${id}`] === "on" }))
          .sort((x, y) => (Number.isFinite(x.pos) ? x.pos : 99) - (Number.isFinite(y.pos) ? y.pos : 99));
        input = {
          partner: { name: b.partner_name, logo: b.partner_logo || null, url: b.partner_url || null },
          eyebrow: b.eyebrow, headline: b.headline, intro: paras(b.intro),
          primaryCta: b.primaryCta, secondaryCta: b.secondaryCta, freeNote: b.freeNote,
          heroVisual: HERO_VISUALS.includes(b.heroVisual) ? b.heroVisual : current.config.heroVisual,
          ...Object.fromEntries(BLOCKS.map((k) => [k, { heading: b[`${k}_heading`], body: paras(b[`${k}_body`]) }])),
          benefits: { heading: b.benefits_heading, intro: b.benefits_intro, items: rows(b, "ben", ["title", "body"]) },
          evidence: { heading: b.evidence_heading, items: rows(b, "ev", ["quote", "name", "role", "note", "approved"]).map((r) => ({ ...r, approved: r.approved === "on" })) },
          faq: { heading: b.faq_heading, items: rows(b, "faq", ["q", "a"]) },
          closing: { heading: b.closing_heading, body: b.closing_body },
          sections: order.map(({ id, visible }) => ({ id: id as SectionId, visible })),
          campaign: b.campaign || null,
          seo: { title: b.seo_title, description: b.seo_description },
        };
      }
      const v = normaliseConfig(input, current.config);
      if (!v.ok) throw new Invalid(v.errors.join(" "));

      const variants = rows(b, "var", ["id", "label", "weight", "headline", "intro", "primaryCta", "secondaryCta", "heroVisual", "order"])
        .filter((r) => r.id)
        .map((r) => ({ id: r.id, label: r.label, weight: r.weight === "" ? 1 : Number(r.weight), overrides: { headline: r.headline, intro: r.intro ? paras(r.intro) : undefined, primaryCta: r.primaryCta, secondaryCta: r.secondaryCta, heroVisual: r.heroVisual || undefined, order: r.order } }));
      const e = normaliseExperiment({
        status: b.exp_status, name: b.exp_name, variants,
        startedAt: current.experiment.startedAt, endedAt: current.experiment.endedAt,
        minVisitorsPerVariant: b.exp_min_visitors, minPurchasesPerVariant: b.exp_min_purchases, minDays: b.exp_min_days,
      });
      if (!e.ok) throw new Invalid(e.errors.join(" "));
      // A restarted experiment is a new test: its clock and results start again.
      if (e.experiment.status === "running" && current.experiment.status === "ended") { e.experiment.startedAt = null; e.experiment.endedAt = null; }
      await saveCampaign(row.id, { slug, name: str(b.name, "Name", 100, true), status, partnerId, config: v.config, experiment: e.experiment }, me.id);
      return backTo(ctx, b, `Campaign saved (${status}).`, "ok");
    }
    throw new Invalid("Unknown action.");
  } catch (err) {
    return backTo(ctx, b, err instanceof Error ? err.message : "Failed.", "bad", back);
  }
};
