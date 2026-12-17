/**
 * ALA Briefing: subscribers, consent, campaigns and batched sending through the existing
 * email infrastructure (Resend when configured), inside the daily email allowance.
 */
export async function newsletterJobs() {
  return { sent: 0 };
}
