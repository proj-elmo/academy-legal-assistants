import type { APIRoute } from "astro";
import { cpdRecord } from "~/lib/server/cpd";
import { toCsv } from "~/lib/server/admin-csv";
import { londonDay } from "~/lib/server/time";

/** The signed-in member's CPD log as CSV. */
export const GET: APIRoute = async ({ locals }) => {
  const u = locals.user;
  if (!u) return new Response("Please sign in", { status: 401 });
  const rows = await cpdRecord(u.id);
  const csv = toCsv(
    ["completed_on", "unit_id", "unit_title", "category", "estimated_minutes", "score_percent", "competencies"],
    rows.map((r) => [londonDay(r.completedAt), r.unit, r.title, r.category, r.minutes, Math.round(r.score * 1000) / 10, r.competencies.map((c) => `${c.id} ${c.correct}/${c.total}`).join("; ")]),
  );
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="ala-cpd-record-${londonDay()}.csv"`,
      "cache-control": "no-store",
    },
  });
};
