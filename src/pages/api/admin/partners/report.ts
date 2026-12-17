import type { APIRoute } from "astro";
import { json } from "~/lib/web/http";
import { getEnv } from "~/lib/server/env";
import { timingSafeEqual } from "~/lib/server/crypto";
import { audit, limitByIp } from "~/lib/server/security";
import { toCsv } from "~/lib/server/admin-csv";
import { londonMidnight } from "~/lib/server/admin";
import { addDaysToDay, londonDay, DAY_MS } from "~/lib/server/time";
import { REPORTS, buildReport, tableToObjects, type KindFilter, type ReportName } from "~/lib/server/admin-partners";

/**
 * Read-only reports API for the affiliate and partnership programme (documented in docs/PARTNERS_API.md).
 *
 *   GET /api/admin/partners/report?report=<name>&from=YYYY-MM-DD&to=YYYY-MM-DD&partner=<id>&campaign=<id>&kind=affiliate|organisation&format=json|csv
 *
 * Authorised by an administrator session, or by `Authorization: Bearer <REPORTS_API_TOKEN>` when that secret
 * is configured. Reports are aggregates keyed by partner: no learner names, emails or account ids, and no
 * partner contact or payout details.
 */
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export const GET: APIRoute = async (ctx) => {
  const auth = ctx.request.headers.get("authorization") ?? "";
  const bearer = /^Bearer\s+(.+)$/i.exec(auth)?.[1]?.trim() ?? "";
  const secret = getEnv().REPORTS_API_TOKEN ?? "";
  let actor: string | null = null;
  let via: "session" | "token";
  if (bearer) {
    if (!(await limitByIp(ctx.request, "reports-api", 120, 60))) return json({ ok: false, error: "Too many requests" }, 429, { "retry-after": "60" });
    if (!secret || secret.length < 16 || !timingSafeEqual(bearer, secret)) {
      return json({ ok: false, error: "Invalid token" }, 401, { "www-authenticate": 'Bearer realm="ala-reports"' });
    }
    via = "token";
  } else if (ctx.locals.user?.role === "admin") {
    actor = ctx.locals.user.id;
    via = "session";
  } else {
    if (!(await limitByIp(ctx.request, "reports-api", 120, 60))) return json({ ok: false, error: "Too many requests" }, 429, { "retry-after": "60" });
    return json({ ok: false, error: "Authentication required" }, 401, { "www-authenticate": 'Bearer realm="ala-reports"' });
  }

  const sp = ctx.url.searchParams;
  const report = (sp.get("report") ?? "overview") as ReportName;
  if (!REPORTS.includes(report)) return json({ ok: false, error: "Unknown report", reports: REPORTS }, 400);
  const today = londonDay();
  let to = sp.get("to") ?? "";
  let from = sp.get("from") ?? "";
  if (!DAY_RE.test(to) || to > today) to = today;
  if (!DAY_RE.test(from) || from > to) from = addDaysToDay(to, -29);
  if (Date.parse(to) - Date.parse(from) > 3660 * DAY_MS) from = addDaysToDay(to, -3660); // at most ten years
  const range = { from: londonMidnight(from), to: londonMidnight(addDaysToDay(to, 1)) };
  const partner = sp.get("partner")?.slice(0, 60) || null;
  const campaign = sp.get("campaign")?.toLowerCase().replace(/[^a-z0-9-]+/g, "-").slice(0, 40) || null;
  const kindRaw = sp.get("kind") ?? "";
  const kind: KindFilter = kindRaw === "affiliate" || kindRaw === "organisation" ? kindRaw : "";
  const format = sp.get("format") === "csv" ? "csv" : "json";

  const table = await buildReport(report, { range, partner, campaign, kind });
  await audit(actor, "partners.report", report, { via, format, from, to, partner, campaign, kind: kind || null, rows: table.rows.length }, ctx.request);
  if (format === "csv") {
    return new Response("\uFEFF" + toCsv(table.header, table.rows), {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="ala-partners-${report}-${from}-to-${to}.csv"`,
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
      },
    });
  }
  return json({
    ok: true, report, generatedAt: new Date().toISOString(),
    params: { from, to, partner, campaign, kind: kind || null, timezone: "Europe/London", currency: "GBP" },
    columns: table.header, rows: tableToObjects(table),
  });
};
