/**
 * Administration read models for the affiliate and partnership programme: the executive overview,
 * commercial intelligence tables and the report catalogue shared by the admin pages, the CSV exports
 * and the read-only reports API (/api/admin/partners/report).
 *
 * Every report here is aggregated or keyed by partner. No learner identity (name, email, user id)
 * is ever returned. Partner contact emails and payout details are not returned by reports either.
 */
import { all, first, run } from "./db";
import { audit } from "./security";
import { Invalid, intIn, poundsToPence, str, asList, londonMidnight } from "./admin";
import { addDaysToDay } from "./time";
import type { PartnerTerms } from "../engine/commission";
import type { PartnerRow } from "./partners";
import { getSettings } from "./settings";
import { netOfVat } from "../engine/commission";
import { funnel, series, byProduct, instalmentCompletion, partnerLeague, retentionBySource, type Range } from "./partner-reports";
import type { Cell } from "./admin-csv";

export type KindFilter = "" | "affiliate" | "organisation";
export const pctOf = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 0);
const n = async (sql: string, ...p: unknown[]) => (await first<{ n: number }>(sql, ...p))?.n ?? 0;

/** Partner kind that acquired a learner (first eligible referred order), else 'direct'. */
const SOURCE_OF_USER = (col: string) =>
  `COALESCE((SELECT pt.kind FROM order_attributions oa JOIN partners pt ON pt.id = oa.partner_id WHERE oa.user_id = ${col} AND oa.status = 'eligible' ORDER BY oa.created_at LIMIT 1), 'direct')`;

/** Collected revenue in a range by acquisition source (direct | affiliate | organisation). Pence, inc. VAT, net of refunds. */
export async function revenueBySource(r: Range) {
  const rows = await all<{ source: string; payments: number; gross: number; refunds: number }>(
    `SELECT ${SOURCE_OF_USER("p.user_id")} AS source, COUNT(*) AS payments, COALESCE(SUM(p.amount_pence), 0) AS gross, COALESCE(SUM(p.refunded_pence), 0) AS refunds
     FROM payments p WHERE p.created_at >= ? AND p.created_at < ? AND p.status IN ('paid','refunded','partially_refunded','disputed') AND p.amount_pence > 0
     GROUP BY source`,
    r.from, r.to,
  );
  const s = await getSettings();
  const out = ["direct", "affiliate", "organisation"].map((source) => {
    const x = rows.find((y) => y.source === source);
    const collected = (x?.gross ?? 0) - (x?.refunds ?? 0);
    return { source, payments: x?.payments ?? 0, grossPence: x?.gross ?? 0, refundsPence: x?.refunds ?? 0, collectedPence: collected, netPence: netOfVat(collected, s.affiliates.vatRatePercent) };
  });
  const total = out.reduce((a, b) => a + b.collectedPence, 0);
  return out.map((x) => ({ ...x, sharePercent: pctOf(x.collectedPence, total) }));
}

export async function overview(r: Range) {
  const [counts, f, src, liab, paid, paidAll, flagsOpen, pendingApps, batches, payoutsAwaiting] = await Promise.all([
    all<{ kind: string; status: string; n: number }>("SELECT kind, status, COUNT(*) AS n FROM partners GROUP BY kind, status"),
    funnel(null, r),
    revenueBySource(r),
    all<{ status: string; s: number }>("SELECT status, COALESCE(SUM(amount_pence), 0) AS s FROM commissions WHERE status IN ('pending','approved','payable','disputed') GROUP BY status"),
    n("SELECT COALESCE(SUM(amount_pence), 0) AS n FROM payouts WHERE status = 'paid' AND paid_at >= ? AND paid_at < ?", r.from, r.to),
    n("SELECT COALESCE(SUM(amount_pence), 0) AS n FROM payouts WHERE status = 'paid'"),
    n("SELECT COUNT(*) AS n FROM partner_flags WHERE status = 'open'"),
    n("SELECT COUNT(*) AS n FROM partners WHERE kind = 'affiliate' AND status = 'pending'"),
    all<{ id: string; period: string; status: string; total_pence: number; count: number }>("SELECT id, period, status, total_pence, count FROM payout_batches WHERE status IN ('draft','approved','exported') ORDER BY created_at DESC"),
    n("SELECT COUNT(*) AS n FROM partner_enquiries WHERE status = 'new'"),
  ]);
  const c = (kind: string, status?: string) => counts.filter((x) => x.kind === kind && (!status || x.status === status)).reduce((a, b) => a + b.n, 0);
  const referred = src.filter((x) => x.source !== "direct");
  const grossReferred = referred.reduce((a, b) => a + b.collectedPence, 0);
  const netReferred = referred.reduce((a, b) => a + b.netPence, 0);
  const l = (st: string) => liab.find((x) => x.status === st)?.s ?? 0;
  const liabilities = l("pending") + l("approved") + l("payable");
  const enrolments = f.purchases;
  return {
    affiliates: { total: c("affiliate"), active: c("affiliate", "active"), pending: pendingApps },
    organisations: { total: c("organisation"), active: c("organisation", "active") },
    traffic: { clicks: f.clicks, uniqueVisitors: f.uniqueVisitors, lessonStarts: f.lessonStarts, registrations: f.registrations, enrolments },
    revenue: { grossReferredPence: grossReferred, netReferredPence: netReferred, commissionInRangePence: f.commissionPence, retainedPence: netReferred - f.commissionPence },
    liabilities: { pendingPence: l("pending"), approvedPence: l("approved"), payablePence: l("payable"), disputedPence: l("disputed"), totalPence: liabilities },
    paid: { inRangePence: paid, allTimePence: paidAll },
    rates: { clickToRegistration: pctOf(f.registrations, f.uniqueVisitors || f.clicks), clickToEnrolment: pctOf(enrolments, f.uniqueVisitors || f.clicks), registrationToEnrolment: pctOf(enrolments, f.registrations), clickToLesson: f.rates.clickToLesson },
    bySource: src,
    openFlags: flagsOpen,
    newEnquiries: payoutsAwaiting,
    batches,
  };
}

// ------------------------------------------------------------------ intelligence

/** Traffic quality per partner: click → lesson → registration → purchase. */
export async function trafficQuality(r: Range, kind: KindFilter = "", campaign?: string | null) {
  const cf = campaign ? " AND campaign = ?" : "";
  const cp = campaign ? [campaign] : [];
  const [partners, clicks, events, orders] = await Promise.all([
    all<{ id: string; name: string; kind: string; status: string; audience: string | null }>(`SELECT id, name, kind, status, COALESCE(audience_type, org_type) AS audience FROM partners ${kind ? "WHERE kind = ?" : ""}`, ...(kind ? [kind] : [])),
    all<{ partner_id: string; n: number; u: number; s: number }>(`SELECT partner_id, SUM(CASE WHEN suspicious = 0 THEN 1 ELSE 0 END) AS n, COUNT(DISTINCT CASE WHEN suspicious = 0 THEN visitor END) AS u, SUM(suspicious) AS s FROM referral_clicks WHERE created_at >= ? AND created_at < ?${cf} GROUP BY partner_id`, r.from, r.to, ...cp),
    all<{ partner_id: string; event: string; n: number }>(`SELECT partner_id, event, COUNT(*) AS n FROM attribution_events WHERE created_at >= ? AND created_at < ?${cf} GROUP BY partner_id, event`, r.from, r.to, ...cp),
    all<{ partner_id: string; n: number }>(`SELECT partner_id, COUNT(*) AS n FROM order_attributions WHERE status = 'eligible' AND created_at >= ? AND created_at < ?${cf} GROUP BY partner_id`, r.from, r.to, ...cp),
  ]);
  return partners.map((p) => {
    const c = clicks.find((x) => x.partner_id === p.id);
    const ev = (e: string) => events.find((x) => x.partner_id === p.id && x.event === e)?.n ?? 0;
    const visitors = c?.u || c?.n || 0;
    const lessons = ev("free_lesson_start"), regs = ev("register");
    const purchases = Math.max(ev("purchase"), orders.find((x) => x.partner_id === p.id)?.n ?? 0);
    return {
      id: p.id, name: p.name, kind: p.kind, status: p.status, audience: p.audience ?? "",
      clicks: c?.n ?? 0, suspiciousClicks: c?.s ?? 0, visitors, lessonStarts: lessons, lessonCompletions: ev("free_lesson_complete"), registrations: regs, purchases,
      clickToLesson: pctOf(lessons, visitors), lessonToRegister: pctOf(regs, lessons), registerToPurchase: pctOf(purchases, regs), clickToPurchase: pctOf(purchases, visitors),
    };
  }).filter((x) => x.clicks || x.registrations || x.purchases || x.lessonStarts)
    .sort((a, b) => b.clickToPurchase - a.clickToPurchase || b.purchases - a.purchases || b.clicks - a.clicks);
}

/** Campaigns across all partners. */
export async function campaigns(r: Range, kind: KindFilter = "", campaign?: string | null) {
  const kf = kind ? " AND p.kind = ?" : "";
  const kp = kind ? [kind] : [];
  const cf = campaign ? " AND x.campaign = ?" : "";
  const cp = campaign ? [campaign] : [];
  const [clicks, events, orders, money] = await Promise.all([
    all<{ pid: string; name: string; kind: string; campaign: string | null; n: number }>(`SELECT p.id AS pid, p.name, p.kind, x.campaign, COUNT(*) AS n FROM referral_clicks x JOIN partners p ON p.id = x.partner_id WHERE x.suspicious = 0 AND x.created_at >= ? AND x.created_at < ?${kf}${cf} GROUP BY p.id, x.campaign`, r.from, r.to, ...kp, ...cp),
    all<{ pid: string; name: string; kind: string; campaign: string | null; event: string; n: number }>(`SELECT p.id AS pid, p.name, p.kind, x.campaign, x.event, COUNT(*) AS n FROM attribution_events x JOIN partners p ON p.id = x.partner_id WHERE x.created_at >= ? AND x.created_at < ?${kf}${cf} GROUP BY p.id, x.campaign, x.event`, r.from, r.to, ...kp, ...cp),
    all<{ pid: string; name: string; kind: string; campaign: string | null; n: number }>(`SELECT p.id AS pid, p.name, p.kind, x.campaign, COUNT(*) AS n FROM order_attributions x JOIN partners p ON p.id = x.partner_id WHERE x.status = 'eligible' AND x.created_at >= ? AND x.created_at < ?${kf}${cf} GROUP BY p.id, x.campaign`, r.from, r.to, ...kp, ...cp),
    all<{ pid: string; name: string; kind: string; campaign: string | null; g: number; c: number }>(`SELECT p.id AS pid, p.name, p.kind, x.campaign, COALESCE(SUM(c.gross_pence), 0) AS g, COALESCE(SUM(c.amount_pence), 0) AS c FROM commissions c JOIN order_attributions x ON x.id = c.order_attribution_id JOIN partners p ON p.id = c.partner_id WHERE c.status != 'reversed' AND c.occurred_at >= ? AND c.occurred_at < ?${kf}${cf} GROUP BY p.id, x.campaign`, r.from, r.to, ...kp, ...cp),
  ]);
  const key = (pid: string, c: string | null) => `${pid}|${c ?? ""}`;
  const meta = new Map<string, { pid: string; name: string; kind: string; campaign: string | null }>();
  for (const x of [...clicks, ...events, ...orders, ...money]) meta.set(key(x.pid, x.campaign), { pid: x.pid, name: x.name, kind: x.kind, campaign: x.campaign });
  return [...meta.entries()].map(([k, m]) => {
    const ev = (e: string) => events.find((x) => key(x.pid, x.campaign) === k && x.event === e)?.n ?? 0;
    const c = clicks.find((x) => key(x.pid, x.campaign) === k)?.n ?? 0;
    const o = Math.max(orders.find((x) => key(x.pid, x.campaign) === k)?.n ?? 0, ev("purchase"));
    const mm = money.find((x) => key(x.pid, x.campaign) === k);
    return {
      partnerId: m.pid, partner: m.name, kind: m.kind, campaign: m.campaign ?? "(none)", clicks: c, lessonStarts: ev("free_lesson_start"), registrations: ev("register"),
      purchases: o, conversion: pctOf(o, c), grossPence: mm?.g ?? 0, commissionPence: mm?.c ?? 0,
    };
  }).sort((a, b) => b.conversion - a.conversion || b.grossPence - a.grossPence || b.clicks - a.clicks);
}

/** Co-branded landing pages: clicks to /partners/<slug>, partner-page attributions and purchases. */
export async function landingPages(r: Range) {
  const pages = await all<{ id: string; slug: string; status: string; partner_id: string; name: string }>(
    "SELECT pg.id, pg.slug, pg.status, pg.partner_id, p.name FROM partner_pages pg JOIN partners p ON p.id = pg.partner_id ORDER BY pg.created_at",
  );
  const out = [];
  for (const pg of pages) {
    const dest = `/partners/${pg.slug}`;
    const [clicks, attr, regs, orders] = await Promise.all([
      first<{ n: number; u: number }>("SELECT COUNT(*) AS n, COUNT(DISTINCT visitor) AS u FROM referral_clicks WHERE destination = ? AND suspicious = 0 AND created_at >= ? AND created_at < ?", dest, r.from, r.to),
      n("SELECT COUNT(*) AS n FROM attributions WHERE partner_id = ? AND source = 'partner-page' AND created_at >= ? AND created_at < ?", pg.partner_id, r.from, r.to),
      n("SELECT COUNT(*) AS n FROM attribution_events e JOIN attributions a ON a.id = e.attribution_id WHERE a.partner_id = ? AND a.source = 'partner-page' AND e.event = 'register' AND e.created_at >= ? AND e.created_at < ?", pg.partner_id, r.from, r.to),
      n("SELECT COUNT(*) AS n FROM order_attributions WHERE partner_id = ? AND source = 'partner-page' AND status = 'eligible' AND created_at >= ? AND created_at < ?", pg.partner_id, r.from, r.to),
    ]);
    const visits = Math.max(clicks?.n ?? 0, attr);
    out.push({ id: pg.id, slug: pg.slug, status: pg.status, partner: pg.name, clicks: clicks?.n ?? 0, attributions: attr, registrations: regs, purchases: orders, conversion: pctOf(orders, visits) });
  }
  return out.sort((a, b) => b.purchases - a.purchases || b.conversion - a.conversion || b.clicks - a.clicks);
}

/** Audiences (affiliate audience type / organisation type): free lesson → paid certification. */
export async function audiences(r: Range, kind: KindFilter = "") {
  const rows = await trafficQuality(r, kind);
  const m = new Map<string, { audience: string; partners: number; clicks: number; lessonStarts: number; lessonCompletions: number; registrations: number; purchases: number }>();
  for (const x of rows) {
    const k = x.audience || "(not given)";
    const a = m.get(k) ?? { audience: k, partners: 0, clicks: 0, lessonStarts: 0, lessonCompletions: 0, registrations: 0, purchases: 0 };
    a.partners++; a.clicks += x.clicks; a.lessonStarts += x.lessonStarts; a.lessonCompletions += x.lessonCompletions; a.registrations += x.registrations; a.purchases += x.purchases;
    m.set(k, a);
  }
  return [...m.values()].map((a) => ({ ...a, lessonCompletionRate: pctOf(a.lessonCompletions, a.lessonStarts), lessonToPaid: pctOf(a.purchases, a.lessonCompletions || a.lessonStarts) }))
    .sort((a, b) => b.purchases - a.purchases || b.lessonCompletions - a.lessonCompletions);
}

/** Enrolments by product and acquisition channel. */
export async function productByChannel(r: Range) {
  const rows = await all<{ source: string; product: string; plan: string; n: number; amount: number }>(
    `SELECT ${SOURCE_OF_USER("e.user_id")} AS source, e.product, e.payment_plan AS plan, COUNT(*) AS n, COALESCE(SUM(e.amount_pence), 0) AS amount
     FROM enrolments e WHERE e.created_at >= ? AND e.created_at < ? AND e.status IN ('active','refunded') GROUP BY source, e.product, e.payment_plan ORDER BY source, e.product`,
    r.from, r.to,
  );
  return rows.map((x) => ({ source: x.source, product: x.product, plan: x.plan, enrolments: x.n, amountPence: x.amount }));
}

/** Instalment completion overall and by acquisition source. */
export async function instalmentsBySource() {
  const overall = await instalmentCompletion(null);
  const byKind = await all<{ source: string; plans: number; completed: number; inProgress: number; refunded: number }>(
    `SELECT p.kind AS source, COUNT(*) AS plans,
       SUM(CASE WHEN e.instalments_paid >= e.instalments_total AND e.status = 'active' THEN 1 ELSE 0 END) AS completed,
       SUM(CASE WHEN e.instalments_paid < e.instalments_total AND e.status = 'active' THEN 1 ELSE 0 END) AS inProgress,
       SUM(CASE WHEN e.status = 'refunded' THEN 1 ELSE 0 END) AS refunded
     FROM order_attributions o JOIN partners p ON p.id = o.partner_id JOIN enrolments e ON e.user_id = o.user_id
     WHERE o.order_key LIKE 'enrolment:%' AND o.plan = 'instalments' GROUP BY p.kind`,
  );
  const direct = await first<{ plans: number; completed: number; inProgress: number; refunded: number }>(
    `SELECT COUNT(*) AS plans,
       SUM(CASE WHEN e.instalments_paid >= e.instalments_total AND e.status = 'active' THEN 1 ELSE 0 END) AS completed,
       SUM(CASE WHEN e.instalments_paid < e.instalments_total AND e.status = 'active' THEN 1 ELSE 0 END) AS inProgress,
       SUM(CASE WHEN e.status = 'refunded' THEN 1 ELSE 0 END) AS refunded
     FROM enrolments e WHERE e.payment_plan = 'instalments' AND NOT EXISTS (SELECT 1 FROM order_attributions o WHERE o.user_id = e.user_id AND o.status = 'eligible')`,
  );
  const fix = (x: { plans: number; completed: number | null; inProgress: number | null; refunded: number | null } | null, source: string) => ({
    source, plans: x?.plans ?? 0, completed: x?.completed ?? 0, inProgress: x?.inProgress ?? 0, refunded: x?.refunded ?? 0, completionRate: pctOf(x?.completed ?? 0, x?.plans ?? 0),
  });
  return { overall: fix(overall, "referred (all partners)"), rows: [fix(direct, "direct"), ...["affiliate", "organisation"].map((k) => fix(byKind.find((y) => y.source === k) ?? null, k))] };
}

export async function league(r: Range, kind: KindFilter = "") {
  return (await partnerLeague(r)).filter((x) => !kind || x.kind === kind).filter((x) => x.clicks || x.orders || x.grossPence);
}

// ------------------------------------------------------------------ reports catalogue (JSON / CSV)

export const REPORTS = [
  "overview", "league", "funnel", "series", "campaigns", "products", "retention", "instalments", "commissions", "payouts", "flags",
  "quality", "landing-pages", "audiences", "channels", "sources",
] as const;
export type ReportName = (typeof REPORTS)[number];

export interface ReportParams { range: Range; partner?: string | null; campaign?: string | null; kind?: KindFilter }
export interface Table { header: string[]; rows: Cell[][] }

const p2 = (pence: number | null | undefined) => (pence === null || pence === undefined ? null : Math.round(pence) / 100);
const isoD = (t: number | null | undefined) => (t ? new Date(t).toISOString() : null);

/** Build a report as a header + rows table (money in pounds, two decimals; timestamps ISO 8601 UTC). */
export async function buildReport(name: ReportName, q: ReportParams): Promise<Table> {
  const r = q.range;
  switch (name) {
    case "overview": {
      const o = await overview(r);
      const kv: [string, Cell][] = [
        ["affiliates_total", o.affiliates.total], ["affiliates_active", o.affiliates.active], ["affiliates_pending_review", o.affiliates.pending],
        ["organisations_total", o.organisations.total], ["organisations_active", o.organisations.active],
        ["referral_clicks", o.traffic.clicks], ["referral_unique_visitors", o.traffic.uniqueVisitors], ["referred_lesson_starts", o.traffic.lessonStarts],
        ["referred_registrations", o.traffic.registrations], ["referred_enrolments", o.traffic.enrolments],
        ["gross_referred_revenue_gbp", p2(o.revenue.grossReferredPence)], ["net_referred_revenue_ex_vat_gbp", p2(o.revenue.netReferredPence)],
        ["commission_accrued_in_range_gbp", p2(o.revenue.commissionInRangePence)], ["revenue_retained_gbp", p2(o.revenue.retainedPence)],
        ["commission_liabilities_gbp", p2(o.liabilities.totalPence)], ["commission_pending_gbp", p2(o.liabilities.pendingPence)], ["commission_approved_gbp", p2(o.liabilities.approvedPence)],
        ["commission_payable_gbp", p2(o.liabilities.payablePence)], ["commission_disputed_gbp", p2(o.liabilities.disputedPence)],
        ["commission_paid_in_range_gbp", p2(o.paid.inRangePence)], ["commission_paid_all_time_gbp", p2(o.paid.allTimePence)],
        ["rate_click_to_registration_pct", o.rates.clickToRegistration], ["rate_click_to_enrolment_pct", o.rates.clickToEnrolment], ["rate_registration_to_enrolment_pct", o.rates.registrationToEnrolment],
        ["open_flags", o.openFlags], ["payout_batches_open", o.batches.length],
      ];
      return { header: ["metric", "value"], rows: kv.map(([k, v]) => [k, v]) };
    }
    case "sources": {
      const rows = await revenueBySource(r);
      return { header: ["source", "payments", "gross_gbp", "refunds_gbp", "collected_gbp", "net_ex_vat_gbp", "share_pct"], rows: rows.map((x) => [x.source, x.payments, p2(x.grossPence), p2(x.refundsPence), p2(x.collectedPence), p2(x.netPence), x.sharePercent]) };
    }
    case "league": {
      const rows = await league(r, q.kind ?? "");
      return { header: ["partner_id", "partner", "kind", "status", "clicks", "orders", "gross_gbp", "net_ex_vat_gbp", "commission_gbp", "net_contribution_gbp"], rows: rows.map((x) => [x.id, x.name, x.kind, x.status, x.clicks, x.orders, p2(x.grossPence), p2(x.netPence), p2(x.commissionPence), p2(x.contributionPence)]) };
    }
    case "funnel": {
      const f = await funnel(q.partner ?? null, r, q.campaign ?? null);
      return {
        header: ["clicks", "unique_visitors", "lesson_starts", "lesson_completions", "registrations", "purchases", "gross_gbp", "net_ex_vat_gbp", "commission_gbp", "click_to_lesson_pct", "lesson_to_register_pct", "register_to_purchase_pct", "click_to_purchase_pct"],
        rows: [[f.clicks, f.uniqueVisitors, f.lessonStarts, f.lessonCompletions, f.registrations, f.purchases, p2(f.grossPence), p2(f.netPence), p2(f.commissionPence), f.rates.clickToLesson, f.rates.lessonToRegister, f.rates.registerToPurchase, f.rates.clickToPurchase]],
      };
    }
    case "series": {
      const days = (r.to - r.from) / 86_400_000;
      const rows = await series(q.partner ?? null, r, days > 120 ? "month" : days > 45 ? "week" : "day");
      return { header: ["period", "clicks", "purchases", "gross_gbp", "commission_gbp"], rows: rows.map((x) => [x.key, x.clicks, x.purchases, p2(x.grossPence), p2(x.commissionPence)]) };
    }
    case "campaigns": {
      const rows = (await campaigns(r, q.kind ?? "", q.campaign)).filter((x) => !q.partner || x.partnerId === q.partner);
      return { header: ["partner_id", "partner", "kind", "campaign", "clicks", "lesson_starts", "registrations", "purchases", "conversion_pct", "gross_gbp", "commission_gbp"], rows: rows.map((x) => [x.partnerId, x.partner, x.kind, x.campaign, x.clicks, x.lessonStarts, x.registrations, x.purchases, x.conversion, p2(x.grossPence), p2(x.commissionPence)]) };
    }
    case "products": {
      const rows = await byProduct(q.partner ?? null, r);
      return { header: ["product", "orders", "gross_gbp", "commission_gbp"], rows: rows.map((x) => [x.product, x.orders, p2(x.grossPence), p2(x.commissionPence)]) };
    }
    case "channels": {
      const rows = await productByChannel(r);
      return { header: ["source", "product", "plan", "enrolments", "list_amount_gbp"], rows: rows.map((x) => [x.source, x.product, x.plan, x.enrolments, p2(x.amountPence)]) };
    }
    case "retention": {
      const rows = await retentionBySource();
      return { header: ["source", "enrolled_learners", "active_members", "retention_pct"], rows: rows.map((x) => [x.source, x.members, x.active, pctOf(x.active, x.members)]) };
    }
    case "instalments": {
      const x = await instalmentsBySource();
      return { header: ["source", "plans", "completed", "in_progress", "refunded", "completion_pct"], rows: [x.overall, ...x.rows].map((y) => [y.source, y.plans, y.completed, y.inProgress, y.refunded, y.completionRate]) };
    }
    case "quality": {
      const rows = (await trafficQuality(r, q.kind ?? "", q.campaign)).filter((x) => !q.partner || x.id === q.partner);
      return {
        header: ["partner_id", "partner", "kind", "audience", "clicks", "suspicious_clicks", "visitors", "lesson_starts", "lesson_completions", "registrations", "purchases", "click_to_lesson_pct", "lesson_to_register_pct", "register_to_purchase_pct", "click_to_purchase_pct"],
        rows: rows.map((x) => [x.id, x.name, x.kind, x.audience, x.clicks, x.suspiciousClicks, x.visitors, x.lessonStarts, x.lessonCompletions, x.registrations, x.purchases, x.clickToLesson, x.lessonToRegister, x.registerToPurchase, x.clickToPurchase]),
      };
    }
    case "landing-pages": {
      const rows = await landingPages(r);
      return { header: ["page_id", "slug", "status", "partner", "clicks", "attributions", "registrations", "purchases", "conversion_pct"], rows: rows.map((x) => [x.id, x.slug, x.status, x.partner, x.clicks, x.attributions, x.registrations, x.purchases, x.conversion]) };
    }
    case "audiences": {
      const rows = await audiences(r, q.kind ?? "");
      return { header: ["audience", "partners", "clicks", "lesson_starts", "lesson_completions", "registrations", "purchases", "lesson_completion_pct", "lesson_to_paid_pct"], rows: rows.map((x) => [x.audience, x.partners, x.clicks, x.lessonStarts, x.lessonCompletions, x.registrations, x.purchases, x.lessonCompletionRate, x.lessonToPaid]) };
    }
    case "commissions": {
      const rows = await all<Record<string, any>>(
        `SELECT c.id, c.partner_id, p.name AS partner, p.kind, c.entry_type, c.product, c.gross_pence, c.net_pence, c.rate_bps, c.amount_pence, c.status, c.occurred_at, c.eligible_at, c.approved_at, c.payout_id, o.campaign
         FROM commissions c JOIN partners p ON p.id = c.partner_id LEFT JOIN order_attributions o ON o.id = c.order_attribution_id
         WHERE c.occurred_at >= ? AND c.occurred_at < ?${q.partner ? " AND c.partner_id = ?" : ""}${q.campaign ? " AND o.campaign = ?" : ""}${q.kind ? " AND p.kind = ?" : ""} ORDER BY c.occurred_at DESC LIMIT 20000`,
        r.from, r.to, ...(q.partner ? [q.partner] : []), ...(q.campaign ? [q.campaign] : []), ...(q.kind ? [q.kind] : []),
      );
      return {
        header: ["commission_id", "partner_id", "partner", "kind", "entry_type", "product", "campaign", "gross_gbp", "net_ex_vat_gbp", "rate_pct", "amount_gbp", "status", "occurred_at", "eligible_at", "approved_at", "payout_id"],
        rows: rows.map((x) => [x.id, x.partner_id, x.partner, x.kind, x.entry_type, x.product, x.campaign, p2(x.gross_pence), p2(x.net_pence), x.rate_bps / 100, p2(x.amount_pence), x.status, isoD(x.occurred_at), isoD(x.eligible_at), isoD(x.approved_at), x.payout_id]),
      };
    }
    case "payouts": {
      const rows = await all<Record<string, any>>(
        `SELECT po.id, po.batch_id, po.partner_id, p.name AS partner, p.kind, po.period, po.amount_pence, po.status, po.method, po.reference, po.created_at, po.approved_at, po.paid_at
         FROM payouts po JOIN partners p ON p.id = po.partner_id WHERE po.created_at >= ? AND po.created_at < ?${q.partner ? " AND po.partner_id = ?" : ""}${q.kind ? " AND p.kind = ?" : ""} ORDER BY po.created_at DESC LIMIT 20000`,
        r.from, r.to, ...(q.partner ? [q.partner] : []), ...(q.kind ? [q.kind] : []),
      );
      return {
        header: ["payout_id", "batch_id", "partner_id", "partner", "kind", "period", "amount_gbp", "status", "method", "reference", "created_at", "approved_at", "paid_at"],
        rows: rows.map((x) => [x.id, x.batch_id, x.partner_id, x.partner, x.kind, x.period, p2(x.amount_pence), x.status, x.method, x.reference, isoD(x.created_at), isoD(x.approved_at), isoD(x.paid_at)]),
      };
    }
    case "flags": {
      const rows = await all<Record<string, any>>(
        `SELECT f.id, f.partner_id, p.name AS partner, f.kind, f.severity, f.status, f.created_at, f.resolved_at FROM partner_flags f LEFT JOIN partners p ON p.id = f.partner_id
         WHERE f.kind != 'monthly-summary' AND f.created_at >= ? AND f.created_at < ?${q.partner ? " AND f.partner_id = ?" : ""} ORDER BY f.created_at DESC LIMIT 20000`,
        r.from, r.to, ...(q.partner ? [q.partner] : []),
      );
      return { header: ["flag_id", "partner_id", "partner", "kind", "severity", "status", "created_at", "resolved_at"], rows: rows.map((x) => [x.id, x.partner_id, x.partner, x.kind, x.severity, x.status, isoD(x.created_at), isoD(x.resolved_at)]) };
    }
  }
}

/** Table → array of objects for JSON responses. */
export const tableToObjects = (t: Table) => t.rows.map((r) => Object.fromEntries(t.header.map((h, i) => [h, r[i] ?? null])));

// ------------------------------------------------------------------ shared admin helpers

export const KIND_LABEL: Record<string, string> = { affiliate: "Affiliate", organisation: "Organisation", direct: "Direct" };
export const STATUS_TAG: Record<string, string> = {
  active: "tag-ok", pending: "tag-warn", unverified: "tag-muted", suspended: "tag-bad", rejected: "tag-muted", closed: "tag-muted",
  approved: "tag-ok", payable: "tag-gold", paid: "tag-ok", reversed: "tag-muted", disputed: "tag-bad", draft: "tag-muted", exported: "tag-gold",
  cancelled: "tag-muted", failed: "tag-bad", open: "tag-warn", dismissed: "tag-muted", actioned: "tag-ok", published: "tag-ok", preview: "tag-gold", archived: "tag-muted",
  new: "tag-warn", contacted: "tag-gold", qualified: "tag-gold", converted: "tag-ok", declined: "tag-muted", ended: "tag-muted", expired: "tag-muted",
  info: "tag-muted", warning: "tag-warn", critical: "tag-bad", eligible: "tag-ok", blocked: "tag-bad",
};

/** Flatten a flag's detail JSON into readable "key: value" pairs (values truncated). */
export function describeDetail(json: string | null): [string, string][] {
  if (!json) return [];
  try {
    const v = JSON.parse(json);
    if (v === null || typeof v !== "object") return [["detail", String(v).slice(0, 200)]];
    return Object.entries(v).filter(([, x]) => x !== null && x !== undefined && x !== "").map(([k, x]) => [k, (/At$/.test(k) && typeof x === "number" && x > 1e12 ? new Date(x).toISOString().slice(0, 16).replace("T", " ") + " UTC" : typeof x === "object" ? JSON.stringify(x) : String(x)).slice(0, 240)]);
  } catch { return [["detail", json.slice(0, 200)]]; }
}

/** Non-secret payout reference fields as stored by the partner (never full account numbers). */
export function payoutDetails(json: string | null): Record<string, string> {
  if (!json) return {};
  try {
    const v = JSON.parse(json);
    if (!v || typeof v !== "object") return {};
    return Object.fromEntries(Object.entries(v).filter(([k, x]) => k !== "updatedAt" && x !== null && x !== undefined && typeof x !== "object").map(([k, x]) => [k, String(x).slice(0, 120)]));
  } catch { return {}; }
}

/** Payee name from the payout details, falling back to the account name. */
export function payeeName(details: Record<string, string>, fallback: string) {
  return details.holder || details.accountName || details.account_name || details.payeeName || details.payee || details.name || fallback;
}

// ------------------------------------------------------------------ mutations shared by several admin routes


export const CODE_PRODUCTS = ["certification", "complete", "all"] as const;

/** A decimal percentage between min and max (e.g. 27.5). */
export function percentIn(v: unknown, label: string, min = 0, max = 100): number {
  const s = String(v ?? "").trim().replace(/%$/, "");
  const x = Number(s);
  if (!s || !Number.isFinite(x) || x < min || x > max || Math.round(x * 100) !== x * 100) throw new Invalid(`${label} must be a percentage between ${min} and ${max} (up to two decimals).`);
  return x;
}
const optPercent = (v: unknown, label: string, max = 50) => (v === undefined || v === null || String(v).trim() === "" ? undefined : percentIn(v, label, 0, max));
const optInt = (v: unknown, label: string, min: number, max: number) => (v === undefined || v === null || String(v).trim() === "" ? undefined : intIn(v, label, min, max));
const optMoney = (v: unknown, label: string, max = 10_000) => (v === undefined || v === null || String(v).trim() === "" ? undefined : poundsToPence(v, label, 0, max));
function optDay(v: unknown, label: string, endOfDay = false): number | null {
  const s = String(v ?? "").trim();
  if (!s) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new Invalid(`${label} must be a date.`);
  return endOfDay ? londonMidnight(addDaysToDay(s, 1)) - 1 : londonMidnight(s);
}

/**
 * Issue a promotional code tied to a partner. The percentage must be one of the programme's allowed code
 * percentages unless the administrator explicitly overrides it (with a reason, recorded in the audit log).
 */
export async function issuePartnerCode(partner: Pick<PartnerRow, "id" | "code" | "kind" | "name">, b: Record<string, any>, actorId: string, allowed: number[], request?: Request) {
  const percent = intIn(b.percent, "Discount percent", 1, 100);
  const override = b.override === "on" || b.override === "1" || b.override === true;
  const reason = str(b.override_reason, "Override reason", 300);
  if (!allowed.includes(percent)) {
    if (!override) throw new Invalid(`Discount must be one of the allowed code percentages (${allowed.join("%, ")}%) unless you override it.`);
    if (reason.length < 5) throw new Invalid("Give a reason for overriding the allowed code percentages.");
    if (percent > 50) throw new Invalid("Partner codes are capped at 50% off.");
  }
  const product = (CODE_PRODUCTS as readonly string[]).includes(String(b.product)) ? String(b.product) : "certification";
  const code = (str(b.code, "Code", 32) || `${partner.code}${percent}`).toUpperCase();
  if (!/^[A-Z0-9_-]{3,32}$/.test(code)) throw new Invalid("Code must be 3–32 letters, digits, - or _.");
  if (await first("SELECT 1 FROM discount_codes WHERE code = ? COLLATE NOCASE", code)) throw new Invalid(`Code ${code} already exists.`);
  const max = b.max_redemptions === "" || b.max_redemptions === undefined ? null : intIn(b.max_redemptions, "Max redemptions", 1, 1_000_000);
  const expires = optDay(b.expires, "Expiry", true);
  const description = str(b.description, "Description", 200) || `${partner.kind === "affiliate" ? "Affiliate" : "Partner"} code: ${partner.name}`;
  await run(
    "INSERT INTO discount_codes (code, description, percent_off, amount_off_pence, product, max_redemptions, redemptions, expires_at, active, created_at, partner_id) VALUES (?, ?, ?, NULL, ?, ?, 0, ?, 1, ?, ?)",
    code, description, percent, product, max, expires ? expires + 1 : null, Date.now(), partner.id,
  );
  await audit(actorId, "partner.code_issued", partner.id, { code, percent, product, max, expires, override: !allowed.includes(percent) ? reason : null }, request);
  return code;
}

export interface TermsChange { terms: PartnerTerms; summary: string[] }

/** Parse the organisation terms form. Every PartnerTerms field; blank means "use the programme default". */
export function parseTerms(b: Record<string, any>, before: PartnerTerms): TermsChange {
  const t: PartnerTerms = {};
  const set = <K extends keyof PartnerTerms>(k: K, v: PartnerTerms[K] | undefined) => { if (v !== undefined && v !== null && !(Array.isArray(v) && !v.length) && !(typeof v === "object" && !Array.isArray(v) && !Object.keys(v as object).length)) t[k] = v; };
  set("percent", optPercent(b.percent, "Commission percent"));
  set("fixedFeePence", optMoney(b.fixedFee, "Fixed referral fee", 1000));
  const pp: Record<string, number> = {};
  for (const prod of ["certification", "complete", "membership"]) { const v = optPercent(b[`pp_${prod}`], `${prod} percent`); if (v !== undefined) pp[prod] = v; }
  set("productPercent", pp);
  const mins = asList(b.vt_min), pcts = asList(b.vt_percent);
  const tiers: { minMonthlyEnrolments: number; percent: number }[] = [];
  for (let i = 0; i < Math.max(mins.length, pcts.length); i++) {
    if (!String(mins[i] ?? "").trim() && !String(pcts[i] ?? "").trim()) continue;
    tiers.push({ minMonthlyEnrolments: intIn(mins[i], `Volume tier ${i + 1} enrolments`, 1, 100_000), percent: percentIn(pcts[i], `Volume tier ${i + 1} percent`, 0, 50) });
  }
  tiers.sort((a, c) => a.minMonthlyEnrolments - c.minMonthlyEnrolments);
  if (new Set(tiers.map((x) => x.minMonthlyEnrolments)).size !== tiers.length) throw new Invalid("Volume tiers must have different enrolment thresholds.");
  set("volumeTiers", tiers);
  set("memberDiscountPercent", optPercent(b.memberDiscountPercent, "Member discount", 50));
  const bulk: Record<string, number> = {};
  for (const prod of ["certification", "complete"]) { const v = optMoney(b[`bulk_${prod}`], `Seat price (${prod})`, 5000); if (v !== undefined) bulk[prod] = v; }
  set("bulkSeatPricePence", bulk);
  set("complimentarySeats", optInt(b.complimentarySeats, "Complimentary seats", 0, 10_000));
  set("attributionDays", optInt(b.attributionDays, "Attribution window", 1, 365));
  set("payoutThresholdPence", optMoney(b.payoutThreshold, "Payout threshold", 10_000));
  set("holdDays", optInt(b.holdDays, "Holding period", 0, 180));
  if (b.payoutSchedule === "monthly" || b.payoutSchedule === "quarterly") t.payoutSchedule = b.payoutSchedule;
  set("renewalPercent", optPercent(b.renewalPercent, "Renewal percent"));
  const starts = optDay(b.startsAt, "Start date"), ends = optDay(b.endsAt, "End date", true);
  if (starts) t.startsAt = starts;
  if (ends) t.endsAt = ends;
  if (starts && ends && ends <= starts) throw new Invalid("The end date must be after the start date.");
  set("eligibleProducts", asList(b.eligibleProducts).filter((x) => ["certification", "complete", "membership"].includes(x)));
  const countries = String(b.countries ?? "").split(/[\s,]+/).map((x) => x.trim().toUpperCase()).filter(Boolean);
  if (countries.some((c) => !/^[A-Z]{2}$/.test(c))) throw new Invalid("Countries must be two-letter ISO codes, e.g. GB, IE.");
  set("countries", [...new Set(countries)].slice(0, 50));
  const ref = str(b.agreementRef, "Agreement reference", 80); if (ref) t.agreementRef = ref;
  const notes = str(b.notes, "Notes", 2000); if (notes) t.notes = notes;
  return { terms: t, summary: describeTermsChange(before, t) };
}

const LABELS: Record<string, string> = {
  percent: "commission percent", fixedFeePence: "fixed referral fee", productPercent: "product-specific percentages", volumeTiers: "volume tiers",
  memberDiscountPercent: "member discount", bulkSeatPricePence: "group seat prices", complimentarySeats: "complimentary seats", attributionDays: "attribution window",
  payoutThresholdPence: "payout threshold", holdDays: "holding period", payoutSchedule: "payout schedule", renewalPercent: "renewal commission",
  startsAt: "start date", endsAt: "end date", eligibleProducts: "eligible products", countries: "countries", agreementRef: "agreement reference", notes: "notes",
};

/** Human summary of which terms changed (used in the email to the partner and the audit log). */
export function describeTermsChange(a: PartnerTerms, b: PartnerTerms): string[] {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  const out: string[] = [];
  const fmt = (k: string, v: unknown): string => {
    if (v === undefined || v === null) return "programme default";
    if (k.endsWith("Pence") && typeof v === "number") return `£${(v / 100).toFixed(2)}`;
    if (k === "startsAt" || k === "endsAt") return new Date(v as number).toISOString().slice(0, 10);
    if (k === "holdDays" || k === "attributionDays") return `${v} days`;
    if (typeof v === "number") return `${v}%`;
    if (Array.isArray(v)) return v.length ? v.map((x) => (typeof x === "object" ? `${(x as any).percent}% from ${(x as any).minMonthlyEnrolments}/month` : String(x))).join(", ") : "none";
    if (typeof v === "object") return Object.entries(v as Record<string, number>).map(([kk, vv]) => `${kk} ${k === "bulkSeatPricePence" ? `£${(vv / 100).toFixed(2)}` : `${vv}%`}`).join(", ");
    return String(v);
  };
  for (const k of keys) {
    if (k === "notes") continue;
    const x = (a as any)[k], y = (b as any)[k];
    if (JSON.stringify(x) === JSON.stringify(y)) continue;
    out.push(`${LABELS[k] ?? k}: ${fmt(k, y)}`);
  }
  return out;
}

export const RESOURCE_CATEGORIES = ["brand", "banner", "social", "email", "newsletter", "caption", "campaign", "description", "guidelines", "faq"];
export const RESOURCE_KINDS = ["text", "image", "file", "page"];
export const RESOURCE_CHANNELS = ["", "website", "newsletter", "linkedin", "instagram", "x", "email", "print"];
