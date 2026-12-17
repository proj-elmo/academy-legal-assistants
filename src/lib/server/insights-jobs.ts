/**
 * Scheduled editorial work. `insightsHourly` runs every hour (scheduled publication);
 * `insightsDaily` runs with the daily cron (analytics roll-up, link audit, recommendations,
 * potential-conflict scan, review queues). Everything here is deterministic and rule-based, and
 * never makes destructive editorial changes: overdue reviews become `review-due` findings, the
 * article status is never changed automatically.
 *
 * Each step has a time budget so a run stays within Worker CPU limits; skipped steps are reported
 * and simply run again the next day.
 */
import { all } from "./db";
import { getSettings } from "./settings";
import { publishDue } from "./insights-checks";
import { onArticlePublished, computeRecommendations } from "./seo-links";
import { runAudit, runConflictScan } from "./seo-audit";
import { rollupDay } from "./insights-analytics";
import { addDaysToDay, londonDay } from "./time";

export async function insightsHourly() {
  const now = Date.now();
  const due = await all<{ id: string }>("SELECT id FROM ins_articles WHERE status = 'scheduled' AND scheduled_at <= ?", now);
  const published = await publishDue(now);
  // publishArticle already runs the bidirectional workflow; this repeat is idempotent and covers a failure there.
  const linked: string[] = [];
  if (due.length) {
    const live = await all<{ id: string }>(`SELECT id FROM ins_articles WHERE status = 'published' AND id IN (${due.map(() => "?").join(",")})`, ...due.map((d) => d.id));
    for (const a of live.slice(0, 10)) {
      try { await onArticlePublished(a.id); linked.push(a.id); } catch (e) { console.error("bidirectional linking failed", a.id, e); }
    }
  }
  return { published, linked: linked.length };
}

export async function insightsDaily() {
  const t0 = Date.now();
  const elapsed = () => Date.now() - t0;
  const out: Record<string, unknown> = {};
  const today = londonDay();
  // Yesterday is final; the two days before are re-rolled to pick up late events. Today is partial.
  const days = [addDaysToDay(today, -1), addDaysToDay(today, -2), addDaysToDay(today, -3), today];
  out.rollup = [];
  for (const d of days) (out.rollup as unknown[]).push(await rollupDay(d));
  if ((await getSettings()).insights.analysis !== "worker") {
    out.analysis = "offline: run `node scripts/insights-cli.mjs analyse` (the free Workers plan's CPU limit is too small for a full-site audit)";
    out.ms = elapsed();
    return out;
  }
  try { out.recommendations = await computeRecommendations({ budgetMs: 12_000 }); } catch (e) { out.recommendations = { error: String(e).slice(0, 200) }; }
  try { out.audit = await runAudit(); } catch (e) { out.audit = { error: String(e).slice(0, 200) }; }
  if (elapsed() < 20_000) {
    try { out.conflicts = await runConflictScan({ budgetMs: Math.max(3_000, 25_000 - elapsed()) }); } catch (e) { out.conflicts = { error: String(e).slice(0, 200) }; }
  } else out.conflicts = { skipped: "time budget" };
  out.ms = elapsed();
  return out;
}
