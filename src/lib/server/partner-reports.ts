/**
 * Aggregated performance reporting for affiliates, organisations and administrators.
 * Partners only ever see aggregates: no learner names, emails or account ids leave this module
 * except through `adminOrderRows`, which is for administrators only.
 */
import { all, first } from "./db";
import { DAY_MS } from "./time";

export interface Range { from: number; to: number }
export const lastDays = (n: number, now = Date.now()): Range => ({ from: now - n * DAY_MS, to: now });

export interface Funnel {
  clicks: number; uniqueVisitors: number; lessonStarts: number; lessonCompletions: number; registrations: number; purchases: number;
  grossPence: number; netPence: number; commissionPence: number;
  rates: { clickToLesson: number; lessonToRegister: number; registerToPurchase: number; clickToPurchase: number };
}

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 0);

/** Funnel for one partner (or all partners when partnerId is null), optionally for one campaign. */
export async function funnel(partnerId: string | null, r: Range, campaign?: string | null): Promise<Funnel> {
  const pf = partnerId ? "partner_id = ?" : "1 = 1";
  const pp = partnerId ? [partnerId] : [];
  const cf = campaign ? " AND campaign = ?" : "";
  const cp = campaign ? [campaign] : [];
  const [clicks, events, money] = await Promise.all([
    first<{ n: number; u: number }>(`SELECT COUNT(*) AS n, COUNT(DISTINCT visitor) AS u FROM referral_clicks WHERE ${pf} AND suspicious = 0 AND created_at >= ? AND created_at < ?${cf}`, ...pp, r.from, r.to, ...cp),
    all<{ event: string; n: number }>(`SELECT event, COUNT(*) AS n FROM attribution_events WHERE ${pf} AND created_at >= ? AND created_at < ?${cf} GROUP BY event`, ...pp, r.from, r.to, ...cp),
    first<{ g: number; n: number; c: number }>(
      `SELECT COALESCE(SUM(c.gross_pence), 0) AS g, COALESCE(SUM(c.net_pence), 0) AS n, COALESCE(SUM(c.amount_pence), 0) AS c
       FROM commissions c LEFT JOIN order_attributions o ON o.id = c.order_attribution_id
       WHERE ${partnerId ? "c.partner_id = ?" : "1 = 1"} AND c.occurred_at >= ? AND c.occurred_at < ?${campaign ? " AND o.campaign = ?" : ""} AND c.status != 'reversed'`,
      ...pp, r.from, r.to, ...cp,
    ),
  ]);
  const ev = (e: string) => events.find((x) => x.event === e)?.n ?? 0;
  const f = {
    clicks: clicks?.n ?? 0, uniqueVisitors: clicks?.u ?? 0, lessonStarts: ev("free_lesson_start"), lessonCompletions: ev("free_lesson_complete"),
    registrations: ev("register"), purchases: ev("purchase"), grossPence: money?.g ?? 0, netPence: money?.n ?? 0, commissionPence: money?.c ?? 0,
  };
  // Purchases by referral code (no click) still count: use order attributions as the floor.
  const orders = await first<{ n: number }>(`SELECT COUNT(*) AS n FROM order_attributions WHERE ${pf} AND created_at >= ? AND created_at < ? AND status = 'eligible'${cf}`, ...pp, r.from, r.to, ...cp);
  f.purchases = Math.max(f.purchases, orders?.n ?? 0);
  return {
    ...f,
    rates: {
      clickToLesson: pct(f.lessonStarts, f.uniqueVisitors || f.clicks), lessonToRegister: pct(f.registrations, f.lessonStarts),
      registerToPurchase: pct(f.purchases, f.registrations), clickToPurchase: pct(f.purchases, f.uniqueVisitors || f.clicks),
    },
  };
}

/** Daily, weekly or monthly series of clicks, purchases and commission. */
export async function series(partnerId: string | null, r: Range, bucket: "day" | "week" | "month" = "day") {
  const fmt = bucket === "month" ? "%Y-%m" : bucket === "week" ? "%Y-W%W" : "%Y-%m-%d";
  const pf = partnerId ? "partner_id = ? AND " : "";
  const pp = partnerId ? [partnerId] : [];
  const [c, p, m] = await Promise.all([
    all<{ k: string; n: number }>(`SELECT strftime('${fmt}', created_at / 1000, 'unixepoch') AS k, COUNT(*) AS n FROM referral_clicks WHERE ${pf}suspicious = 0 AND created_at >= ? AND created_at < ? GROUP BY k`, ...pp, r.from, r.to),
    all<{ k: string; n: number }>(`SELECT strftime('${fmt}', created_at / 1000, 'unixepoch') AS k, COUNT(*) AS n FROM order_attributions WHERE ${pf}status = 'eligible' AND created_at >= ? AND created_at < ? GROUP BY k`, ...pp, r.from, r.to),
    all<{ k: string; n: number; g: number }>(`SELECT strftime('${fmt}', occurred_at / 1000, 'unixepoch') AS k, COALESCE(SUM(amount_pence), 0) AS n, COALESCE(SUM(gross_pence), 0) AS g FROM commissions WHERE ${pf}status != 'reversed' AND occurred_at >= ? AND occurred_at < ? GROUP BY k`, ...pp, r.from, r.to),
  ]);
  const keys = new Set<string>();
  const step = bucket === "month" ? 28 * DAY_MS : bucket === "week" ? 7 * DAY_MS : DAY_MS;
  for (let t = r.from; t < r.to; t += step) {
    const d = new Date(t);
    keys.add(bucket === "month" ? d.toISOString().slice(0, 7) : bucket === "week" ? `${d.getUTCFullYear()}-W${String(weekOfYear(d)).padStart(2, "0")}` : d.toISOString().slice(0, 10));
  }
  for (const x of [...c, ...p, ...m]) keys.add(x.k);
  return [...keys].sort().map((k) => ({
    key: k, clicks: c.find((x) => x.k === k)?.n ?? 0, purchases: p.find((x) => x.k === k)?.n ?? 0,
    commissionPence: m.find((x) => x.k === k)?.n ?? 0, grossPence: m.find((x) => x.k === k)?.g ?? 0,
  }));
}

function weekOfYear(d: Date) {
  // Matches SQLite %W: week of the year, Monday as the first day, 00-53.
  const start = Date.UTC(d.getUTCFullYear(), 0, 1);
  const jan1 = new Date(start).getUTCDay();
  const dayOfYear = Math.floor((d.getTime() - start) / DAY_MS);
  return Math.floor((dayOfYear + ((jan1 + 6) % 7)) / 7);
}

/** Performance by campaign for a partner. */
export async function byCampaign(partnerId: string, r: Range) {
  const rows = await all<{ campaign: string | null; clicks: number }>(
    "SELECT campaign, COUNT(*) AS clicks FROM referral_clicks WHERE partner_id = ? AND suspicious = 0 AND created_at >= ? AND created_at < ? GROUP BY campaign", partnerId, r.from, r.to,
  );
  const orders = await all<{ campaign: string | null; n: number }>("SELECT campaign, COUNT(*) AS n FROM order_attributions WHERE partner_id = ? AND status = 'eligible' AND created_at >= ? AND created_at < ? GROUP BY campaign", partnerId, r.from, r.to);
  const money = await all<{ campaign: string | null; g: number; c: number }>(
    `SELECT o.campaign, COALESCE(SUM(c.gross_pence), 0) AS g, COALESCE(SUM(c.amount_pence), 0) AS c FROM commissions c JOIN order_attributions o ON o.id = c.order_attribution_id
     WHERE c.partner_id = ? AND c.status != 'reversed' AND c.occurred_at >= ? AND c.occurred_at < ? GROUP BY o.campaign`, partnerId, r.from, r.to,
  );
  const events = await all<{ campaign: string | null; event: string; n: number }>("SELECT campaign, event, COUNT(*) AS n FROM attribution_events WHERE partner_id = ? AND created_at >= ? AND created_at < ? GROUP BY campaign, event", partnerId, r.from, r.to);
  const keys = new Set<string | null>([...rows.map((x) => x.campaign), ...orders.map((x) => x.campaign), ...money.map((x) => x.campaign)]);
  return [...keys].map((k) => {
    const ev = (e: string) => events.find((x) => x.campaign === k && x.event === e)?.n ?? 0;
    const clicks = rows.find((x) => x.campaign === k)?.clicks ?? 0;
    const purchases = orders.find((x) => x.campaign === k)?.n ?? 0;
    return {
      campaign: k ?? "(none)", clicks, lessonStarts: ev("free_lesson_start"), registrations: ev("register"), purchases,
      conversion: pct(purchases, clicks), grossPence: money.find((x) => x.campaign === k)?.g ?? 0, commissionPence: money.find((x) => x.campaign === k)?.c ?? 0,
    };
  }).sort((a, b) => b.grossPence - a.grossPence || b.clicks - a.clicks);
}

/** Purchases and commission by product. */
export async function byProduct(partnerId: string | null, r: Range) {
  return all<{ product: string; orders: number; grossPence: number; commissionPence: number }>(
    `SELECT COALESCE(c.product, 'other') AS product, COUNT(DISTINCT c.order_attribution_id) AS orders, COALESCE(SUM(c.gross_pence), 0) AS grossPence, COALESCE(SUM(c.amount_pence), 0) AS commissionPence
     FROM commissions c WHERE ${partnerId ? "c.partner_id = ? AND " : ""}c.status != 'reversed' AND c.occurred_at >= ? AND c.occurred_at < ? GROUP BY COALESCE(c.product, 'other') ORDER BY grossPence DESC`,
    ...(partnerId ? [partnerId] : []), r.from, r.to,
  );
}

/** Instalment plan completion for referred orders (administrators and partners: counts only). */
export async function instalmentCompletion(partnerId: string | null) {
  return first<{ plans: number; completed: number; inProgress: number; refunded: number }>(
    `SELECT COUNT(*) AS plans,
       SUM(CASE WHEN e.instalments_paid >= e.instalments_total AND e.status = 'active' THEN 1 ELSE 0 END) AS completed,
       SUM(CASE WHEN e.instalments_paid < e.instalments_total AND e.status = 'active' THEN 1 ELSE 0 END) AS inProgress,
       SUM(CASE WHEN e.status = 'refunded' THEN 1 ELSE 0 END) AS refunded
     FROM order_attributions o JOIN enrolments e ON e.user_id = o.user_id
     WHERE o.order_key LIKE 'enrolment:%' AND o.plan = 'instalments'${partnerId ? " AND o.partner_id = ?" : ""}`,
    ...(partnerId ? [partnerId] : []),
  );
}

/** Programme-wide league table for administrators: revenue, commission and net contribution per partner. */
export async function partnerLeague(r: Range) {
  return all<{ id: string; name: string; kind: string; status: string; clicks: number; orders: number; grossPence: number; netPence: number; commissionPence: number; contributionPence: number }>(
    `SELECT p.id, p.name, p.kind, p.status,
       (SELECT COUNT(*) FROM referral_clicks k WHERE k.partner_id = p.id AND k.suspicious = 0 AND k.created_at >= ? AND k.created_at < ?) AS clicks,
       (SELECT COUNT(*) FROM order_attributions o WHERE o.partner_id = p.id AND o.status = 'eligible' AND o.created_at >= ? AND o.created_at < ?) AS orders,
       COALESCE((SELECT SUM(gross_pence) FROM commissions c WHERE c.partner_id = p.id AND c.status != 'reversed' AND c.occurred_at >= ? AND c.occurred_at < ?), 0) AS grossPence,
       COALESCE((SELECT SUM(net_pence) FROM commissions c WHERE c.partner_id = p.id AND c.status != 'reversed' AND c.occurred_at >= ? AND c.occurred_at < ?), 0) AS netPence,
       COALESCE((SELECT SUM(amount_pence) FROM commissions c WHERE c.partner_id = p.id AND c.status != 'reversed' AND c.occurred_at >= ? AND c.occurred_at < ?), 0) AS commissionPence,
       0 AS contributionPence
     FROM partners p ORDER BY grossPence DESC, clicks DESC LIMIT 500`,
    r.from, r.to, r.from, r.to, r.from, r.to, r.from, r.to, r.from, r.to,
  ).then((rows) => rows.map((x) => ({ ...x, contributionPence: x.netPence - x.commissionPence })));
}

/**
 * Referred-member retention: of referred learners whose enrolment completed, how many hold an active
 * membership now, by acquisition source (partner kind). Counts only.
 */
export async function retentionBySource() {
  return all<{ source: string; members: number; active: number }>(
    `SELECT COALESCE(p.kind, 'direct') AS source, COUNT(DISTINCT e.user_id) AS members,
       COUNT(DISTINCT CASE WHEN s.status IN ('active','trialing') THEN e.user_id END) AS active
     FROM enrolments e
     LEFT JOIN order_attributions o ON o.user_id = e.user_id AND o.order_key LIKE 'enrolment:%' AND o.status = 'eligible'
     LEFT JOIN partners p ON p.id = o.partner_id
     LEFT JOIN subscriptions s ON s.user_id = e.user_id
     WHERE e.status = 'active' GROUP BY COALESCE(p.kind, 'direct')`,
  );
}
