# Operations runbook

The platform runs itself: learners enrol, learn, sit assessments, receive credentials, subscribe and revalidate with no manual steps. A person is needed only for the escalations listed below.

## Daily automation (cron `17 3 * * *` UTC)

| Job | What it does | On failure |
|---|---|---|
| `cleanup` | Deletes expired sign-in tokens, sessions and rate-limit windows; deletes analytics past retention; removes email bodies after 90 days and enquiry contents after 2 years | Critical alert |
| `reconcile` | Re-syncs Stripe subscriptions whose period ends within a day (catches missed webhooks) | Warning alert per subscription |
| `tiers` | Recomputes directory tiers where time-based status may have changed | Critical alert |
| `cpd` | Annual certification maintenance: backfills a period for holders without one, renews periods whose CPD requirement is met (membership active), lapses the rest, reinstates lapsed members who now qualify, and sends CPD reminders before a period ends (`settings.cpd.reminderDays`) | Critical alert |
| `reminders` | At most one weekly reminder to enrolled learners inactive for 3–21 days who have opted in | Critical alert |
| `backup` | Writes a gzipped JSON dump of business tables to R2 `backups/YYYY-MM-DD.json.gz` and keeps the newest 35 | Critical alert |
| `health` | Raises alerts when: email volume passes 80% of the cap; 5 or more email failures; any failed webhook; a data request open for more than 21 days; unusual traffic. Emails administrators about new critical alerts | — |

The last run time and result are shown on `/admin/system`. To run the jobs by hand:

```bash
curl -X POST -H "Authorization: Bearer $CRON_SECRET" "https://<domain>/api/cron?jobs=backup,health"
```

## Escalation route

1. **Automatic:** a critical alert is written to `alerts` and emailed to every address in `ADMIN_EMAILS`, once per alert.
2. **Operator:** acknowledge the alert at `/admin/system` after acting on it.
3. **Founder decisions:** refunds outside policy, credential revocation, complaints, data-protection requests, pricing changes, live payments, and anything with legal implications.

## Routine tasks

| Task | Where | Frequency |
|---|---|---|
| Review open alerts | `/admin/system` | Daily |
| Support queue (data requests have a one-month statutory deadline) | `/admin/support` | Daily |
| Enquiry spam moderation | `/admin/enquiries` | Weekly |
| KPIs, funnel, MRR, churn | `/admin` and `/admin/analytics` | Weekly |
| Question performance (flags questions that are too easy or too hard) | `/admin/content` | Monthly |
| Content accuracy review against `docs/CONTENT_REVIEW_NOTES.md` | Repository | Before launch, then quarterly and when the law changes |
| Restore drill from backup | Local | Quarterly |

## Common procedures

**Refund.** Open `/admin/payments` and choose Refund on the payment. Stripe processes it, the webhook records it, and a full certification refund sets the enrolment to `refunded` and removes course access. The refund window and the treatment of digital content follow the published refund policy (`/refunds`).

**Revoke a credential** (for example, misconduct under the code of conduct). Open `/admin/certificates` and choose Revoke, then record the reason. The verification page shows the credential as revoked straight away, and the directory tier drops. Reinstating works the same way. Every change is audited.

**Disable a faulty question or simulation.** Open `/admin/content`, find the item and disable it. It is left out of future papers straight away. Correct the source JSON in the repository and redeploy.

**Change prices or thresholds.** Edit them in `/admin/settings`. The change takes effect within about 30 seconds (settings cache) and applies to new checkouts and attempts only.

**Data subject requests.** For access, the learner can download their own data from `/account`; for requests made through support, use the admin user page and its CSV exports. For erasure, the learner can delete their account from `/account`, which anonymises the user, unlists the profile and ends sessions. Payment and certificate records are kept as legally required: payments for accounting purposes, and the credential record so verification stays accurate. That record is anonymised where possible.

**Restore from backup.** Download `backups/<day>.json.gz` from R2, decompress it, and replay the tables into a fresh D1 database with a small script (insert each row in table order). Test this quarterly against a local database (`npm run dev` uses a local D1).

**Email deliverability problem.** Check `/admin/emails` for the outbox log and failure messages. Turning `EMAIL_PROVIDER` to `log` stops sending while keeping a record of what would have been sent.

## Spending protection

- Daily email cap (`limits.emailsPerDay`), with an alert at 80%.
- Traffic anomaly alert.
- All infrastructure runs on usage-based Cloudflare resources with no always-on cost. Set a Cloudflare billing notification as well.
- Never switch on Stripe live mode or upgrade any plan without founder approval.
