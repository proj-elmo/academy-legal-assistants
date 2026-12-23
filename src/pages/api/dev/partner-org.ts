import type { APIRoute } from "astro";
import { first, run } from "~/lib/server/db";
import { getEnv, isProduction } from "~/lib/server/env";
import { newId } from "~/lib/server/crypto";
import { uniqueCode, uniqueSlug } from "~/lib/server/partners";
import { DEFAULT_PAGE, savePage } from "~/lib/server/partner-pages";
import { createPool } from "~/lib/server/groups";

/**
 * Test aid (never in production): institutional partner fixtures for the signed-in user.
 *   POST ?action=create[&name=..][&seats=N][&share=0|1][&branded=0|1][&promo=0|1]
 *        → an active organisation with the user as owner, a licence pool, a published co-branded page and a
 *          draft page (preview token returned). branded=1 approves a same-site logo and accent colour;
 *          promo=1 adds an active discount code tied to the organisation and shows it on the page.
 *   GET  ?action=link&to=<email>&template=group-invite|partner-invite
 *        → the newest sign-in URL sent to that address with that template.
 */
const handler: APIRoute = async ({ locals, url }) => {
  if (isProduction() || getEnv().EMAIL_PROVIDER === "resend") return new Response("Not found", { status: 404 });
  const out = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
  const action = url.searchParams.get("action") ?? "create";

  if (action === "link") {
    const to = (url.searchParams.get("to") ?? "").toLowerCase();
    const template = url.searchParams.get("template") === "partner-invite" ? "partner-invite" : "group-invite";
    const row = await first<{ text: string }>("SELECT text FROM email_outbox WHERE to_email = ? AND template = ? ORDER BY created_at DESC LIMIT 1", to, template);
    const m = row?.text.match(/https?:\/\/\S+\/auth\/verify\?token=[\w%-]+/);
    return out({ url: m?.[0] ?? null });
  }

  const u = locals.user;
  if (!u) return out({ ok: false, error: "Sign in first" }, 401);
  if (action !== "create") return out({ ok: false, error: "Unknown action" }, 400);

  const name = (url.searchParams.get("name") || `Test Organisation ${Math.random().toString(36).slice(2, 6).toUpperCase()}`).slice(0, 80);
  const seats = Math.max(1, Math.min(500, Number(url.searchParams.get("seats")) || 10));
  const share = url.searchParams.get("share") !== "0";
  const branded = url.searchParams.get("branded") === "1";
  const promo = url.searchParams.get("promo") === "1";
  const t = Date.now();
  const id = newId("org_");
  const slug = await uniqueSlug(name);
  const code = await uniqueCode(name);
  await run(
    `INSERT INTO partners (id, kind, name, slug, code, status, contact_email, org_type, terms_json, email_verified_at, approved_at, branding_json, branding_approved_at, created_at, updated_at)
     VALUES (?, 'organisation', ?, ?, ?, 'active', ?, 'professional-body', '{}', ?, ?, ?, ?, ?, ?)`,
    id, name, slug, code, u.email, t, t, branded ? JSON.stringify({ logo: "/brand/wordmark.svg", accent: "#2F5D7C" }) : null, branded ? t : null, t, t,
  );
  await run("INSERT INTO partner_members (partner_id, user_id, role, created_at) VALUES (?, ?, 'owner', ?)", id, u.id, t);
  const poolId = await createPool({ partnerId: id, product: "certification", seats, shareProgress: share, agreementRef: `TEST-${slug.slice(0, 12).toUpperCase()}` }, u.id);

  let promoCode: string | null = null;
  if (promo) {
    promoCode = `${code.slice(0, 6)}10`;
    await run(
      "INSERT OR REPLACE INTO discount_codes (code, description, percent_off, product, max_redemptions, redemptions, expires_at, active, created_at, partner_id) VALUES (?, ?, 10, 'all', NULL, 0, NULL, 1, ?, ?)",
      promoCode, `Test partner code for ${name}`, t, id,
    );
  }
  const config = {
    ...DEFAULT_PAGE,
    orgName: name,
    logo: branded ? "/brand/wordmark.svg" : null,
    accent: branded ? "#2F5D7C" : null,
    eyebrow: "In partnership",
    headline: `Professional development for ${name} members`,
    intro: `${name} members can try the Academy's free interactive lesson, then study towards ALA certification: graded module assessments, certification simulations set in fictional law firms and a final examination.`,
    offer: promo ? `Members receive 10% off with the code below.` : "",
    promoCode,
    campaign: "members",
    seo: { title: `${name} and the Academy of Legal Assistants`, description: `Professional development for ${name} members: free lesson and ALA certification.` },
  };
  const pageSlug = await uniqueSlug(name, "partner_pages");
  const pageId = await savePage({ partnerId: id, slug: pageSlug, status: "published", config }, u.id);
  const draftSlug = await uniqueSlug(`${name} draft`, "partner_pages");
  const draftId = await savePage({ partnerId: id, slug: draftSlug, status: "draft", config: { ...config, headline: `${name} draft page`, campaign: "draft" } }, u.id);
  const draft = await first<{ preview_token: string }>("SELECT preview_token FROM partner_pages WHERE id = ?", draftId);
  return out({ ok: true, orgId: id, name, slug: pageSlug, code, poolId, pageId, promoCode, draftSlug, previewToken: draft?.preview_token ?? null });
};
export const GET = handler;
export const POST = handler;
