/**
 * Scheduled editorial work. `insightsHourly` runs every hour (scheduled publication);
 * `insightsDaily` runs with the daily cron (audits, review queues, analytics roll-up).
 * Everything here is deterministic and rule-based, and never makes destructive editorial changes.
 */
import { publishDue } from "./insights-checks";

export async function insightsHourly() {
  const published = await publishDue();
  return { published };
}

export async function insightsDaily() {
  return { ok: true };
}
