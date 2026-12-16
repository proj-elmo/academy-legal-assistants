import type { APIRoute } from "astro";
import { apiAdmin, json } from "~/lib/web/http";
import { batch, first, run } from "~/lib/server/db";
import { getEnv, isProduction } from "~/lib/server/env";
import { crockford, newId } from "~/lib/server/crypto";
import { fulfilEnrolment, recordSubscriptionPayment, upsertSubscription } from "~/lib/server/payments";
import { buildSearchText, ensureProfile, refreshProfileTier } from "~/lib/server/directory";
import { getSettings } from "~/lib/server/settings";
import { COURSE_ID } from "~/lib/server/status";
import { addMonths } from "~/lib/server/time";
import { MODULES } from "~/lib/content";

/**
 * Preview/test aid (never in production): fills an empty database with clearly labelled sample members
 * so the directory, verification pages and admin screens can be reviewed. Admin only. Idempotent.
 * Every sample is fictional, uses an @example.com address and says "Sample profile" in its bio.
 */
const SAMPLES: { name: string; tier: "free" | "certified" | "active"; years: number; location: string; headline: string; areas: string[]; software: string[]; plan?: "monthly" | "annual"; lessons?: number }[] = [
  { name: "Harriet Okafor", tier: "active", years: 9, location: "Leeds", headline: "Litigation assistant — bundles, disclosure and court filings", areas: ["Litigation and dispute resolution", "Insolvency"], software: ["Microsoft Word", "PDF and bundling tools", "iManage"], plan: "annual" },
  { name: "Tomasz Wiśniewski", tier: "active", years: 6, location: "Manchester", headline: "Residential conveyancing support", areas: ["Residential conveyancing", "Commercial property"], software: ["LEAP", "Microsoft Outlook", "E-signature platforms"], plan: "monthly" },
  { name: "Priya Raman", tier: "active", years: 12, location: "London", headline: "Senior legal assistant to a corporate partner", areas: ["Corporate and commercial", "Banking and finance"], software: ["NetDocuments", "Microsoft Excel", "E-signature platforms"], plan: "annual" },
  { name: "Eleanor Hughes", tier: "certified", years: 4, location: "Cardiff", headline: "Private client — wills, probate and LPAs", areas: ["Private client (wills, probate, trusts)"], software: ["Clio", "Microsoft Word"] },
  { name: "Daniel Mensah", tier: "certified", years: 3, location: "Birmingham", headline: "Employment team assistant", areas: ["Employment", "Regulatory"], software: ["Actionstep", "Microsoft Teams"] },
  { name: "Grace Whitfield", tier: "certified", years: 7, location: "Bristol", headline: "Family law assistant", areas: ["Family"], software: ["Microsoft Outlook", "SharePoint"] },
  { name: "Owen Llewellyn", tier: "free", years: 2, location: "Swansea", headline: "", areas: [], software: [], lessons: 18 },
  { name: "Aisha Rahman", tier: "free", years: 1, location: "Leicester", headline: "", areas: [], software: [], lessons: 40 },
  { name: "Callum Fraser", tier: "free", years: 5, location: "Newcastle", headline: "", areas: [], software: [], lessons: 6 },
  { name: "Sophie Bennett", tier: "free", years: 0, location: "Norwich", headline: "", areas: [], software: [] },
];

const ENQUIRIES = [
  { name: "Rachel Moore", org: "Moore & Daly Solicitors (sample)", requirement: "Permanent role", message: "We are looking for an experienced assistant to support two litigation partners. Would you be open to a conversation about a permanent role?" },
  { name: "James Carter", org: "Carter Legal (sample)", requirement: "Fixed-term or temporary cover", message: "We need maternity cover for six months from March, supporting our conveyancing team. Please let me know if you are available." },
  { name: "Fiona Grant", org: null, requirement: "Freelance or project support", message: "I run a small practice and need help preparing trial bundles for a two-week hearing next month. Is this something you could take on?" },
];

export const POST: APIRoute = async (ctx) => {
  if (isProduction() || getEnv().EMAIL_PROVIDER === "resend") return new Response("Not found", { status: 404 });
  const admin = apiAdmin(ctx);
  if (admin instanceof Response) return admin;
  const s = await getSettings();
  const t = Date.now();
  let created = 0;

  for (const [i, m] of SAMPLES.entries()) {
    const email = `sample.${m.name.split(" ")[0].toLowerCase()}.${i + 1}@example.com`;
    if (await first("SELECT id FROM users WHERE email = ?", email)) continue;
    const id = newId("u_");
    const joined = t - (30 + i * 23) * 86_400_000;
    await run("INSERT INTO users (id, email, name, role, status, created_at, last_login_at, email_verified_at, unsubscribe_token) VALUES (?, ?, ?, 'user', 'active', ?, ?, ?, ?)",
      id, email, m.name, joined, t - i * 3_600_000, joined, crockford(24));
    await ensureProfile(id, m.name, m.years, true);
    const bio = `Sample profile for the preview site — not a real person. ${m.headline ? `${m.name.split(" ")[0]} supports solicitors with ${m.areas.join(" and ").toLowerCase()} matters.` : ""}`.trim();
    await run("UPDATE profiles SET headline = ?, location = ?, bio = ?, practice_areas_json = ?, software_json = ?, availability = ?, search_text = ? WHERE user_id = ?",
      m.headline || null, m.location, bio, JSON.stringify(m.areas), JSON.stringify(m.software), m.tier === "free" ? null : "Available now",
      buildSearchText({ display_name: m.name, headline: m.headline, location: m.location, bio, practiceAreas: m.areas, software: m.software }), id);

    if (m.lessons) {
      const ids = MODULES.flatMap((mod) => mod.lessons.map((l) => [l, mod.id] as const)).slice(0, m.lessons);
      await fulfilEnrolment({ userId: id, amount: s.pricing.certificationPence, provider: "mock", providerRef: `sample_${id}` });
      for (let k = 0; k < ids.length; k += 50) {
        await batch(ids.slice(k, k + 50).map(([l, mod], j) => [
          "INSERT OR IGNORE INTO lesson_progress (user_id, lesson_id, module_id, status, position, started_at, completed_at, updated_at) VALUES (?, ?, ?, 'completed', 0, ?, ?, ?)",
          id, l, mod, joined + (k + j) * 3_600_000, joined + (k + j) * 3_600_000, joined + (k + j) * 3_600_000,
        ] as [string, ...unknown[]]));
      }
    }
    if (m.tier !== "free") {
      await fulfilEnrolment({ userId: id, amount: s.pricing.certificationPence, provider: "mock", providerRef: `sample_${id}` });
      const issued = t - (20 + i * 15) * 86_400_000;
      await run("INSERT INTO certificates (credential_id, user_id, course_id, holder_name, issued_at, status, exam_assessment_id, exam_score) VALUES (?, ?, ?, ?, ?, 'valid', NULL, ?)",
        `ALA-${new Date(issued).getUTCFullYear()}-${crockford(4)}-${crockford(4)}`, id, COURSE_ID, m.name, issued, 0.78 + (i % 4) * 0.04);
      await run("INSERT INTO verifications (user_id, valid_from, valid_until, last_revalidated_at, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(user_id) DO NOTHING",
        id, issued, addMonths(issued, 12), issued, t);
    }
    if (m.tier === "active" && m.plan) {
      const amount = m.plan === "annual" ? s.pricing.annualPence : s.pricing.monthlyPence;
      const subId = `sample_sub_${id}`;
      await upsertSubscription({ userId: id, providerSubId: subId, plan: m.plan, status: "active", periodEnd: addMonths(t, m.plan === "annual" ? 12 : 1), cancelAtPeriodEnd: false, amount });
      await recordSubscriptionPayment({ userId: id, plan: m.plan, amount, provider: "mock", providerRef: `sample_pay_${id}` });
    }
    await refreshProfileTier(id);

    if (m.tier !== "free" && i < ENQUIRIES.length) {
      const e = ENQUIRIES[i];
      await run("INSERT INTO enquiries (id, profile_user_id, name, organisation, email, phone, requirement, message, status, ip_hash, created_at) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, 'new', NULL, ?)",
        newId("enq_"), id, e.name, e.org, `${e.name.split(" ")[0].toLowerCase()}@example.com`, e.requirement, e.message, t - (i + 1) * 7_200_000);
    }
    created++;
  }
  return json({ ok: true, created, total: SAMPLES.length });
};
