# Partner programme: reports API and admin workflows

This document covers the read-only reports API for the affiliate and partnership programme. It also covers the
operational screens under `/admin/partners`. For the programme design (attribution, commission rules and the Stripe
Connect evaluation), see `docs/AFFILIATES.md`.

## Reports API

```
GET /api/admin/partners/report
```

### Authentication

You can authenticate in either of two ways:

- **Administrator session.** You are signed in to `/admin` as a user with `role = 'admin'`. The CSV links on
  `/admin/partners/intelligence` use this method.
- **Bearer token.** Send `Authorization: Bearer <REPORTS_API_TOKEN>`. `REPORTS_API_TOKEN` is an optional Worker
  secret that must be at least 16 characters. While it is unset or shorter, every bearer request gets `401`. The
  server compares tokens in constant time. Set the secret with:

  ```
  npx wrangler secret put REPORTS_API_TOKEN
  ```

  Generate a long random value, for example with `openssl rand -hex 32`. Rotate it by setting a new value; the old one
  stops working straight away.

Bearer and anonymous requests are limited to 120 per minute per IP address and get `429` with `Retry-After: 60` above
that. Every successful call is written to the audit log as `partners.report`, recording the report, parameters,
format, row count and whether the caller used a session or the token.

### Parameters

| Parameter  | Values | Default |
|------------|--------|---------|
| `report`   | One of the reports listed below | `overview` |
| `from`     | `YYYY-MM-DD` (Europe/London day, inclusive) | 29 days before `to` |
| `to`       | `YYYY-MM-DD` (inclusive, no later than today) | today |
| `partner`  | Partner id (`aff_…` / `org_…`) | all partners |
| `campaign` | Campaign slug (lower-case letters, digits, `-`) | all campaigns |
| `kind`     | `affiliate` or `organisation` | both |
| `format`   | `json` or `csv` | `json` |

If a date is invalid or out of range, the API replaces it with the default. The range is capped at ten years
(3,660 days). Some reports ignore some filters:

- `retention` and `instalments` cover all time.
- `flags` ignores `kind` and `campaign`.
- `sources` and `channels` describe all revenue, not only partner revenue.

### Response

JSON responses look like this:

```json
{
  "ok": true,
  "report": "league",
  "generatedAt": "2026-12-17T10:00:00.000Z",
  "params": { "from": "2026-11-18", "to": "2026-12-17", "partner": null, "campaign": null, "kind": null,
              "timezone": "Europe/London", "currency": "GBP" },
  "columns": ["partner_id", "partner", "…"],
  "rows": [{ "partner_id": "aff_…", "partner": "…" }]
}
```

CSV responses are UTF-8 with a byte-order mark and are sent as an attachment named
`ala-partners-<report>-<from>-to-<to>.csv`. If a cell starts with `=`, `+`, `-` or `@`, it is neutralised so that
spreadsheets cannot run it as a formula.

Conventions:

- Money is in **pounds** with two decimals (`*_gbp`). "Net" means net of VAT.
- Percentages are numbers from 0 to 100 (`*_pct`).
- Timestamps are ISO 8601 in UTC. Day boundaries follow Europe/London.

Errors:

| Status | Body | Cause |
|--------|------|-------|
| `400` | `{ ok: false, error: "Unknown report", reports: [...] }` | `report` is not one of the listed reports |
| `401` | `{ ok: false, error: … }` | Missing or invalid token, or no admin session |
| `429` | `{ ok: false, error: … }` | Rate limit exceeded |

### Privacy

Reports are aggregates keyed by partner. They never include:

- learner names, email addresses or account ids
- partner contact details
- partner payout details

Partner names and ids are included because they are the programme's own records. The only exports that contain payout
references are the payout batch CSVs on `/admin/partners/payouts`, which need a session.

### Reports

| `report` | Columns |
|----------|---------|
| `overview` | `metric`, `value`: programme counts, referral traffic, gross and net referred revenue, commission accrued, revenue retained, liabilities by status, paid in range and all time, conversion rates, open flags, open payout batches |
| `league` | `partner_id, partner, kind, status, clicks, orders, gross_gbp, net_ex_vat_gbp, commission_gbp, net_contribution_gbp` |
| `funnel` | `clicks, unique_visitors, lesson_starts, lesson_completions, registrations, purchases, gross_gbp, net_ex_vat_gbp, commission_gbp, click_to_lesson_pct, lesson_to_register_pct, register_to_purchase_pct, click_to_purchase_pct` (one row; use `partner` and `campaign` to narrow it) |
| `series` | `period, clicks, purchases, gross_gbp, commission_gbp`. The period is a day for ranges up to 45 days, a week up to 120 days, and a month beyond that |
| `campaigns` | `partner_id, partner, kind, campaign, clicks, lesson_starts, registrations, purchases, conversion_pct, gross_gbp, commission_gbp` |
| `products` | `product, orders, gross_gbp, commission_gbp` |
| `channels` | `source, product, plan, enrolments, list_amount_gbp` (source is `direct`, `affiliate` or `organisation`) |
| `sources` | `source, payments, gross_gbp, refunds_gbp, collected_gbp, net_ex_vat_gbp, share_pct` |
| `retention` | `source, enrolled_learners, active_members, retention_pct` |
| `instalments` | `source, plans, completed, in_progress, refunded, completion_pct` (the first row is the overall total) |
| `quality` | `partner_id, partner, kind, audience, clicks, suspicious_clicks, visitors, lesson_starts, lesson_completions, registrations, purchases, click_to_lesson_pct, lesson_to_register_pct, register_to_purchase_pct, click_to_purchase_pct` |
| `landing-pages` | `page_id, slug, status, partner, clicks, attributions, registrations, purchases, conversion_pct` (co-branded pages) |
| `audiences` | `audience, partners, clicks, lesson_starts, lesson_completions, registrations, purchases, lesson_completion_pct, lesson_to_paid_pct` |
| `commissions` | `commission_id, partner_id, partner, kind, entry_type, product, campaign, gross_gbp, net_ex_vat_gbp, rate_pct, amount_gbp, status, occurred_at, eligible_at, approved_at, payout_id` (ledger rows, at most 20,000) |
| `payouts` | `payout_id, batch_id, partner_id, partner, kind, period, amount_gbp, status, method, reference, created_at, approved_at, paid_at` |
| `flags` | `flag_id, partner_id, partner, kind, severity, status, created_at, resolved_at` |

The source of a payment is the kind of partner on its first eligible order attribution. If there is no such
attribution, the source is `direct`.

### Examples

```sh
# Programme overview for November, JSON
curl -s -H "Authorization: Bearer $REPORTS_API_TOKEN" \
  "https://<host>/api/admin/partners/report?report=overview&from=2026-11-01&to=2026-11-30"

# Commission ledger for one organisation, CSV
curl -s -H "Authorization: Bearer $REPORTS_API_TOKEN" -o commissions.csv \
  "https://<host>/api/admin/partners/report?report=commissions&partner=org_123&format=csv"

# Affiliate league table for the last 30 days
curl -s -H "Authorization: Bearer $REPORTS_API_TOKEN" \
  "https://<host>/api/admin/partners/report?report=league&kind=affiliate"
```

For local development, add `REPORTS_API_TOKEN=<value>` to `.dev.vars`. It also has to be declared as a secret binding
in `cloudflare.config.ts`.

## Admin workflows (`/admin/partners`)

All state-changing actions post to `/api/admin/partners/*`. These routes require an admin session and a same-origin
request, and every change is recorded in the audit log. Actions that move money or end a relationship require a
reason, and the reason is stored in the audit entry.

| Screen | Purpose |
|--------|---------|
| **Programme overview** | Lists work waiting for review (applications, enquiries, flags, approvals, payout batches). Shows programme KPIs, revenue by source and trend charts. Each chart has a data table. |
| **Affiliates** | Review applications, which come with a risk score and an application-review flag. You can approve, suspend, reject or close an affiliate; suspend, reject and close need a reason. You can set a custom rate (capped at the settings maximum, reason required) or a tier, and issue promotional codes. A code's percentage must be on the allowed list in settings unless you tick Override and give a reason; the cap is 50%. |
| **Organisations** | Create an organisation directly, or convert one from a partnership enquiry. Edit commercial terms; the audit entry records before and after values, and you can email the partner a summary. You can also record agreements, create licence pools, invite and manage team members (at least one owner must remain), approve branding, and manage co-branded pages. |
| **Co-branded pages** | Create a draft, edit it, preview it through a private `?preview=<token>` link (which you can rotate), then publish. Publishing needs an active organisation and a valid configuration. A promotional code on a page must be an active code belonging to that partner. |
| **Partnership enquiries** | Triage enquiries (status and notes) and convert them to organisations. |
| **Commissions** | Approve commissions whose holding period has ended. You can also bulk approve, hold (disputed), return to pending or reverse; reversing needs a reason. The ledger is append-only: corrections are new rows. The screen also shows reconciliation against payments and lets you make manual adjustments. |
| **Payouts** | Payouts are made by **manual bank transfer**. Prepare a batch from payable balances at or above the threshold, approve it, and export the CSV (payee name, amount, period, payment reference and stored bank references). Make the transfers in the bank, then mark each payout paid with the bank reference. You can cancel a batch if you give a reason. |
| **Risk & compliance** | Dismiss or action flags; your note is stored with the flag. For a code request, you can issue the requested code from the flag. |
| **Marketing resources** | Manage approved copy, images and downloads (JPEG, PNG, WebP, PDF or ZIP, up to 10 MB, stored in R2), and edit the brand-use guidelines. |
| **Commercial intelligence** | Filterable analytics: league table, traffic quality, campaigns, landing pages, audiences, channels, retention and instalments. Each table links to its CSV in the reports API. |

Programme-wide settings (standard and maximum rate, tiers, attribution model, terms version, allowed code
percentages) are on `/admin/settings#affiliates`.
