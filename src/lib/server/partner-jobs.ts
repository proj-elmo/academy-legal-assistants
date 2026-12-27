/**
 * Daily automation for the affiliate and partnership programme (run from cron.ts):
 * approve commissions whose holding period has ended, prepare the monthly payout batch on the payout day,
 * send monthly performance summaries, and tidy expired anonymous referrals.
 * Nothing here moves money: payout batches wait for an administrator's approval.
 */
import { all, first, run } from "./db";
import { appUrl, adminEmails } from "./env";
import { sendEmail } from "./email";
import { getSettings } from "./settings";
import { fmtMoney, DAY_MS } from "./time";
import { approveDue, partnerBalances, preparePayoutBatch } from "./commissions";

const monthLabel = (d: Date) => d.toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

export async function partnerJobs(now = Date.now()) {
  const s = await getSettings();
  const out: Record<string, unknown> = {};
  out.approved = await approveDue(now);

  const d = new Date(now);
  const period = d.toISOString().slice(0, 7);
  if (d.getUTCDate() >= s.affiliates.payoutDay && !(await first("SELECT 1 FROM payout_batches WHERE period = ? AND status != 'cancelled'", period))) {
    const b = await preparePayoutBatch(null, now);
    out.payoutBatch = b;
    if (b) for (const to of adminEmails()) {
      await sendEmail("admin-alert", to, { title: "Affiliate payout batch ready for approval", message: `${b.count} payouts totalling ${fmtMoney(b.total)} are ready for review in Admin → Partners → Payouts. Nothing is paid until you approve and export the batch.` }, null);
    }
  }

  // Monthly summary for the month just ended, to active partners with activity. Runs on the 1st to the 3rd
  // so a failed run catches up; the per-partner key stops anyone receiving it twice.
  if (d.getUTCDate() <= 3) {
    const start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1), end = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
    const label = monthLabel(new Date(start));
    const partners = await all<{ id: string; name: string; kind: string; contact_email: string }>("SELECT id, name, kind, contact_email FROM partners WHERE status = 'active'");
    let sent = 0;
    for (const p of partners) {
      const key = `summary:${p.id}:${start}`;
      if (await first("SELECT 1 FROM partner_flags WHERE id = ?", key)) continue;
      const [clicks, ev, com] = await Promise.all([
        first<{ n: number }>("SELECT COUNT(*) AS n FROM referral_clicks WHERE partner_id = ? AND suspicious = 0 AND created_at >= ? AND created_at < ?", p.id, start, end),
        all<{ event: string; n: number }>("SELECT event, COUNT(*) AS n FROM attribution_events WHERE partner_id = ? AND created_at >= ? AND created_at < ? GROUP BY event", p.id, start, end),
        first<{ s: number }>("SELECT COALESCE(SUM(amount_pence), 0) AS s FROM commissions WHERE partner_id = ? AND occurred_at >= ? AND occurred_at < ? AND status != 'reversed'", p.id, start, end),
      ]);
      const n = (e: string) => ev.find((x) => x.event === e)?.n ?? 0;
      if (!(clicks?.n || com?.s)) continue;
      const bal = await partnerBalances(p.id);
      await sendEmail("partner-monthly-summary", p.contact_email, {
        name: p.name, period: label, clicks: clicks?.n ?? 0, lessons: n("free_lesson_start"), registrations: n("register"), enrolments: n("purchase"),
        commission: fmtMoney(com?.s ?? 0), approved: fmtMoney(bal.approved), url: appUrl(p.kind === "affiliate" ? "/affiliate/performance" : `/partner/${p.id}`),
      }, null);
      // Record that the summary was sent (reusing the flags table as a dismissed, informational marker).
      await run("INSERT OR IGNORE INTO partner_flags (id, partner_id, kind, severity, detail_json, status, created_at) VALUES (?, ?, 'monthly-summary', 'info', ?, 'dismissed', ?)", key, p.id, JSON.stringify({ period: label }), now);
      sent++;
    }
    out.summaries = sent;
  }

  // Anonymous referrals that expired more than 30 days ago and were never linked to an account.
  const r = await run("DELETE FROM attributions WHERE user_id IS NULL AND expires_at < ?", now - 30 * DAY_MS);
  out.expiredReferrals = r.meta.changes ?? 0;
  // Referral clicks keep no personal data, but are trimmed with analytics retention.
  await run("DELETE FROM referral_clicks WHERE created_at < ?", now - s.limits.analyticsRetentionDays * DAY_MS);
  return out;
}
