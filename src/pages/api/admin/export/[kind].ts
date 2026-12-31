import type { APIRoute } from "astro";
import { apiAdmin, bad } from "~/lib/web/http";
import { all } from "~/lib/server/db";
import { audit } from "~/lib/server/security";
import { searchUsers, parseRange, dailySeries } from "~/lib/server/admin";
import { toCsv, iso, pounds, type Cell } from "~/lib/server/admin-csv";
import { londonDay } from "~/lib/server/time";

const KINDS = ["users", "payments", "subscriptions", "certificates", "enquiries", "analytics", "search-site", "search-pages", "search-queries"] as const;
type Kind = (typeof KINDS)[number];
const MAX = 50_000;

async function build(kind: Kind, url: URL): Promise<{ header: string[]; rows: Cell[][] }> {
  const sp = url.searchParams;
  switch (kind) {
    case "users": {
      const r = await searchUsers({ q: sp.get("q") ?? "", role: sp.get("role") ?? "", status: sp.get("status") ?? "", enrolled: sp.get("enrolled") ?? "", certified: sp.get("certified") ?? "", active: sp.get("active") ?? "" }, MAX);
      return {
        header: ["id", "email", "name", "role", "status", "registered_at", "last_login_at", "enrolment", "certificate", "credential_id", "directory_tier"],
        rows: r.rows.map((u) => [u.id, u.email, u.name, u.role, u.status, iso(u.created_at), iso(u.last_login_at), u.enr ?? "", u.cert ?? "", u.credential_id ?? "", u.tier ?? ""]),
      };
    }
    case "payments": {
      const rows = await all<Record<string, any>>("SELECT p.*, u.email FROM payments p LEFT JOIN users u ON u.id = p.user_id ORDER BY p.created_at DESC LIMIT ?", MAX);
      return {
        header: ["id", "created_at", "user_id", "email", "kind", "plan", "amount_gbp", "refunded_gbp", "currency", "status", "provider", "provider_ref", "charge_ref"],
        rows: rows.map((p) => [p.id, iso(p.created_at), p.user_id, p.email, p.kind, p.plan, pounds(p.amount_pence), pounds(p.refunded_pence), p.currency, p.status, p.provider, p.provider_ref, p.charge_ref]),
      };
    }
    case "subscriptions": {
      const rows = await all<Record<string, any>>("SELECT s.*, u.email FROM subscriptions s LEFT JOIN users u ON u.id = s.user_id ORDER BY s.created_at DESC LIMIT ?", MAX);
      return {
        header: ["id", "user_id", "email", "plan", "status", "amount_gbp", "current_period_end", "cancel_at_period_end", "created_at", "updated_at", "canceled_at", "provider_sub_id"],
        rows: rows.map((s) => [s.id, s.user_id, s.email, s.plan, s.status, pounds(s.amount_pence), iso(s.current_period_end), !!s.cancel_at_period_end, iso(s.created_at), iso(s.updated_at), iso(s.canceled_at), s.provider_sub_id]),
      };
    }
    case "certificates": {
      const rows = await all<Record<string, any>>(
        "SELECT c.*, u.email, v.valid_until, v.last_revalidated_at FROM certificates c LEFT JOIN users u ON u.id = c.user_id LEFT JOIN verifications v ON v.user_id = c.user_id ORDER BY c.issued_at DESC LIMIT ?",
        MAX,
      );
      return {
        header: ["credential_id", "user_id", "email", "holder_name", "course_id", "issued_at", "status", "exam_score_percent", "revoked_at", "revoked_reason", "verification_valid_until", "last_revalidated_at"],
        rows: rows.map((c) => [c.credential_id, c.user_id, c.email, c.holder_name, c.course_id, iso(c.issued_at), c.status, c.exam_score === null ? "" : Math.round(c.exam_score * 1000) / 10, iso(c.revoked_at), c.revoked_reason, iso(c.valid_until), iso(c.last_revalidated_at)]),
      };
    }
    case "enquiries": {
      const rows = await all<Record<string, any>>("SELECT e.*, pr.display_name FROM enquiries e LEFT JOIN profiles pr ON pr.user_id = e.profile_user_id ORDER BY e.created_at DESC LIMIT ?", MAX);
      return {
        header: ["id", "created_at", "member_user_id", "member_name", "sender_name", "organisation", "sender_email", "sender_phone", "requirement", "message", "status", "viewed_at", "responded_at", "shared_contact"],
        rows: rows.map((e) => [e.id, iso(e.created_at), e.profile_user_id, e.display_name, e.name, e.organisation, e.email, e.phone, e.requirement, e.message, e.status, iso(e.viewed_at), iso(e.responded_at), !!e.shared_contact]),
      };
    }
    case "analytics": {
      const r = parseRange(url, 30);
      const s = await dailySeries(r.from, r.to);
      const ev = await all<{ day: string; name: string; n: number }>("SELECT day, name, COUNT(*) AS n FROM analytics_events WHERE name NOT IN ('pageview', 'pageview_automated') AND day BETWEEN ? AND ? GROUP BY day, name", r.from, r.to);
      const names = [...new Set(ev.map((e) => e.name))].sort();
      const m = new Map(ev.map((e) => [`${e.day}|${e.name}`, e.n]));
      return {
        header: ["day", "pageviews", "distinct_visitors", "registrations", "enrolments", "net_revenue_gbp", ...names.map((n) => `event_${n}`)],
        rows: s.days.map((d, i) => [d, s.pageviews[i], s.visitors[i], s.registrations[i], s.enrolments[i], pounds(s.revenuePence[i]), ...names.map((n) => m.get(`${d}|${n}`) ?? 0)]),
      };
    }
    case "search-site":
    case "search-pages":
    case "search-queries": {
      // The Search Console warehouse, one row per day (and page, or query and page) in the range.
      const day = /^\d{4}-\d{2}-\d{2}$/;
      const to = day.test(sp.get("to") ?? "") ? sp.get("to")! : "9999-12-31";
      const from = day.test(sp.get("from") ?? "") ? sp.get("from")! : "0000-01-01";
      if (kind === "search-site") {
        const rows = await all<Record<string, any>>("SELECT * FROM gsc_site WHERE date BETWEEN ? AND ? ORDER BY date LIMIT ?", from, to, MAX);
        return { header: ["date", "clicks", "impressions", "ctr", "position"], rows: rows.map((r) => [r.date, r.clicks, r.impressions, r.impressions ? (r.clicks / r.impressions).toFixed(4) : 0, r.position]) };
      }
      if (kind === "search-pages") {
        const rows = await all<Record<string, any>>("SELECT * FROM gsc_page WHERE date BETWEEN ? AND ? ORDER BY date, clicks DESC LIMIT ?", from, to, MAX);
        return { header: ["date", "page", "clicks", "impressions", "ctr", "position"], rows: rows.map((r) => [r.date, r.page, r.clicks, r.impressions, r.impressions ? (r.clicks / r.impressions).toFixed(4) : 0, r.position]) };
      }
      const rows = await all<Record<string, any>>("SELECT * FROM gsc_query WHERE date BETWEEN ? AND ? ORDER BY date, clicks DESC LIMIT ?", from, to, MAX);
      return { header: ["date", "query", "page", "clicks", "impressions", "ctr", "position"], rows: rows.map((r) => [r.date, r.query, r.page, r.clicks, r.impressions, r.impressions ? (r.clicks / r.impressions).toFixed(4) : 0, r.position]) };
    }
  }
}

/** GET /api/admin/export/:kind — CSV download (admin only, audited). */
export const GET: APIRoute = async (ctx) => {
  const me = apiAdmin(ctx);
  if (me instanceof Response) return me;
  const kind = ctx.params.kind as Kind;
  if (!KINDS.includes(kind)) return bad("Unknown export", 404);
  const { header, rows } = await build(kind, ctx.url);
  await audit(me.id, "admin.export", kind, { rows: rows.length, query: ctx.url.search || null }, ctx.request);
  return new Response("﻿" + toCsv(header, rows), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="ala-${kind}-${londonDay()}.csv"`,
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
};
