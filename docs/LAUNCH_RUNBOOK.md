# Launch runbook

The order of work to take the Academy from the preview to the live site. Each step says who does it.
Technical background is in `DEPLOYMENT.md`; outstanding founder decisions are in `TASKS.md`.

**Nothing here is done automatically.** Going live, paid plans and live payments each need the founder's approval.

## What has already been checked (26 December 2026)

- **Production build.** Built in production mode and run locally with production settings. `scripts/prelaunch-check.mjs` passed all 24 checks:
  - security headers, including HSTS;
  - robots.txt and a sitemap of public pages only;
  - the development sign-in shortcut, test outbox and mock checkout answer 404;
  - the admin area needs sign-in;
  - the Stripe webhook rejects unsigned calls;
  - the scheduled jobs run only with `CRON_SECRET`.
- **Bundle size.** About 3.1 MB compressed, over the Workers free plan's 3 MB limit. Production therefore needs **Workers Paid** (about $5 a month).
- **Stripe test mode, on the preview, end to end.**
  - Payments: a one-off payment, a declined card, a 3-instalment plan paid to completion (the plan ends itself after the third payment), a failed instalment, a monthly membership, a renewal, and a failed renewal.
  - Account changes: a refund from the admin area, cancellation at the end of the period, and the customer portal.
  - Every webhook event was processed. The failed-payment and plan-complete emails were generated.
- **Accessibility and links.** axe (WCAG 2.1 AA) on every public page, plus keyboard use of the menu, mobile overflow, a crawl for broken links and missing anchors, and titles, descriptions and canonicals.

## 1. Before anything else (founder)

From `TASKS.md`, "Needs founder input before launch":

- company name, number and address, the ICO number and the VAT position. The founder chose (27 December 2026) not to name the legal entity yet, so the placeholders were removed from `/terms`, `/privacy` and `/affiliates/terms`, which now name only "the Academy of Legal Assistants". Add the entity back to all three when it is confirmed;
- lawyer review of the Terms, Refunds, Privacy and affiliate documents;
- a qualified review of the course and CPD content;
- the font licence;
- trade mark checks.

`/affiliates/terms` still says "(draft)" in its title. Settle the affiliate terms or hide the page before launch.

## 2. Accounts (founder, with Claude's guidance)

1. **Cloudflare Workers Paid** on the account that holds the preview (Workers & Pages → Plans).
2. **The domain** on Cloudflare DNS. `cloudflare.config.ts` assumes `academyoflegalassistants.com`. If the domain is different, change `APP_URL` there and `site` in `astro.config.mjs`.
3. **Email: Cloudflare Email Service** (decided on 27 December 2026). In the Cloudflare dashboard, go to Compute → Email Service → Email Sending → **Onboard Domain**, choose `academyoflegalassistants.com` and select **Done**. Cloudflare adds the MX, SPF and DKIM records on `cf-bounce` and a DMARC record (`p=reject`) if none exists. The Worker sends through the `EMAIL` binding from `hello@academyoflegalassistants.com`, so no API key is needed.
   - New accounts start on a low daily sending limit, which Cloudflare raises over time. Ask for a higher one before launch under Manage account → Settings → Limits → Request increase.
   - Sending is still labelled beta. There is no fallback: transactional email goes only through Cloudflare.
   - **Newsletter (ALA Briefing) through Resend** (decided on 28 December 2026). Cloudflare Email Service is for transactional email only, so editions go only through Resend, from `hello@news.academyoflegalassistants.com (replies go to hello@academyoflegalassistants.com)`.
     1. Create a Resend account, add the domain `news.academyoflegalassistants.com` and add the DNS records Resend lists in Cloudflare DNS (Resend can add them automatically through its Cloudflare connection).
     2. Create an API key with sending access, and set it as the `RESEND_API_KEY` secret.
     3. Webhooks → Add endpoint: `https://academyoflegalassistants.com/api/resend/webhook`, events `email.bounced` and `email.complained`. Set its signing secret (`whsec_…`) as `RESEND_WEBHOOK_SECRET`. Bounced addresses are then marked bounced and complaints unsubscribed.
     4. Keep "Emails per day" in Admin → Email marketing → Settings below Resend's free allowance of 100 a day (3,000 a month).
     Until `RESEND_API_KEY` is set, editions wait and nothing is sent another way; Admin → Email marketing says so.
     Admin → Email marketing shows subscribers, list growth, per-edition results (emails sent, site visits from edition links counted anonymously, unsubscribes, bounces, spam complaints), the Resend allowance used and a ready-to-send checklist. Opens are not tracked.
   - Replies to `hello@` need Email Routing (your domain → Email → Email Routing) to forward them to a real inbox.
4. **Stripe live mode.** Activate the account: business details, bank account and identity check.
   - Settings → Business → Public details: the public business name, "Academy of Legal Assistants".
   - Settings → Branding: logo, with colour #14261F.
   - Settings → Payments → Adaptive Pricing: off, so that everyone pays in pounds (recommended).
   - Settings → Payment methods: card, plus Apple Pay and Google Pay if wanted.
   - Settings → Billing → Customer portal: cancellation at the end of the period, card updates, invoice history; then **Save**.
   - Live mode has its own settings: make each of these changes in live mode, not just test mode.

## 3. Secrets (founder, in the Cloudflare dashboard)

Set these on the production Worker `academy-legal-assistants` as type **Secret**, under Settings → Variables and Secrets:

| Secret | Value |
|---|---|
| `RESEND_API_KEY` | ALA Briefing editions only (step 2.3) |
| `RESEND_WEBHOOK_SECRET` | signing secret of the Resend webhook (step 2.3) |
| `STRIPE_SECRET_KEY` | `sk_test_…` first; the `sk_live_…` key only at step 8 |
| `STRIPE_WEBHOOK_SECRET` | from the production webhook endpoint (step 5) |
| `ANALYTICS_SALT` | a random string of 32 or more characters |
| `CRON_SECRET` | a random string of 32 or more characters; keep a copy for the checks |
| `TURNSTILE_SECRET_KEY` | optional. Needs the public site key too (set in `scripts/production-wrangler.mjs`, then redeploy); until both are set, forms skip the check. Create the widget for academyoflegalassistants.com and www in Cloudflare → Turnstile, Managed mode. |

The Worker only exists after the first deploy (step 4), so set the secrets straight after it. The site answers but cannot send email or take payments until they are in.

## 4. First deploy (Claude, after founder approval)

```bash
npm ci
```

```bash
npm run validate:content && npm test
```

```bash
ADMIN_EMAILS=<real admin addresses, comma-separated> npm run deploy
```

The build refuses to run without real `ADMIN_EMAILS`.

**Where `cf deploy` cannot authenticate** (as in the Claude cloud environment, whose proxy cannot supply the separate static-asset upload credential), deploy the same build as two Workers, like the preview. The `ala-db` database must exist first (`npx wrangler d1 create ala-db --location weur`).

```bash
node scripts/preview-inline-assets.mjs
```

```bash
PROD_D1_ID=<ala-db id> ADMIN_EMAILS=<admins> node scripts/production-wrangler.mjs
```

```bash
npx wrangler deploy -c .cloudflare/wrangler.production-static.json
```

```bash
npx wrangler deploy -c .cloudflare/wrangler.production.json
```

Add `PROD_R2=1` once R2 is enabled on the account and the `ala-files` bucket exists. Without it, the site runs without file storage: no photo uploads, Insights image uploads, partner resource files or nightly backups.

**Done on 27 December 2026:** `ala-db` was created in Western Europe, both Workers were deployed with the founder's two admin addresses, and `academyoflegalassistants.com` and `www` were attached as custom domains. The `ala-files` R2 bucket was created in Western Europe the same day and bound with `PROD_R2=1`, which every production deploy now needs. The first deploy creates the `ala-db` database and the `ala-files` bucket. The database tables are created on the first request.

Then attach the domain: Workers & Pages → `academy-legal-assistants` → Settings → Domains & Routes → add `academyoflegalassistants.com` and `www.academyoflegalassistants.com`.

## 5. Stripe webhook for production (founder)

In Stripe test mode, add an event destination with:

- **Scope:** Your account
- **Payload:** Snapshot
- **Endpoint:** `https://academyoflegalassistants.com/api/stripe/webhook`
- **Events:**
  - `checkout.session.completed`
  - `invoice.paid`
  - `invoice.payment_failed`
  - `customer.subscription.created`
  - `customer.subscription.updated`
  - `customer.subscription.deleted`
  - `charge.refunded`
  - `charge.dispute.created`
  - `charge.dispute.closed`

Put its signing secret in `STRIPE_WEBHOOK_SECRET`. Add `charge.dispute.closed` to the preview's endpoint too: the site handles it, and it was missing from the first list.

## 6. Checks (Claude)

```bash
CRON_SECRET=<the secret> node scripts/prelaunch-check.mjs https://academyoflegalassistants.com
```

Every line should read PASS. Then, by hand:

1. Register with an admin address. The sign-in email should arrive in a real inbox, not spam.
2. In `/admin/system`, everything should be green: database, migrations, email, Stripe and cron.
3. Review `/admin/settings`: prices, instalments, membership, limits and the daily email cap. Every price shown on the site comes from here.
4. Preview every email template at `/admin/emails`.
5. Make one test-mode purchase on the live domain with card 4242 4242 4242 4242, then refund it from `/admin/payments`.

## 7. Insights content (Claude, then founder decisions)

The production database starts empty.

1. Import the 40 articles and the architecture over the agent API. Create an agent token in Admin → Insights → Agents.

   ```bash
   ALA_AGENT_TOKEN=<token> node scripts/insights-cli.mjs --base https://academyoflegalassistants.com import
   ```

2. Run `crawl` and `analyse` the same way.
3. In Admin → Insights → Articles, select the articles approved for launch and use **Publish selected together**.
4. Apply the publication dates from `content/insights/publication-dates.json` with **Apply agreed publication dates** in Admin → Insights → Articles, after publishing. Articles not yet live are skipped, so it can be run again after publishing a held article. These are the dates agreed on the preview: one article every 10 business days, back from 21 December 2026, with 35 marked "Updated 23 December 2026". **Decided on 27 December 2026:** production keeps these back-dated dates.
5. Decide on the open SEO conflicts in SEO → Conflicts. On the preview, five articles are held by them.

Published articles no longer link to unpublished ones: those links show as plain text until the target article goes live.

Do not use the preview's sample-member tools. They are switched off in production.

## 8. Live payments (founder approval required)

1. Create the live webhook endpoint as in step 5, in live mode. Put the live `sk_live_…` key and the live signing secret into the production secrets.
2. Make one real purchase and refund it from `/admin/payments`. Stripe keeps its processing fee on a refund, so this costs a little over £2 at standard UK card rates.
3. `/admin/payments` should show the payment and the refund, with every webhook event processed.

The preview refuses live keys, so it stays in test mode.

## 9. Search and monitoring (Claude, with founder access where needed)

- **Search Console:** add a Domain property, verify it with a DNS record, and submit `https://academyoflegalassistants.com/sitemap-index.xml`. See `INSIGHTS.md`, "Search Console".
- **Backups:** the daily job (03:17 UTC) writes `backups/YYYY-MM-DD.json.gz` to the `ala-files` bucket and keeps 35. On the day after launch, check one exists in R2 and in `/admin/system`.
- **Alerts:** `/admin/system` lists alerts, including failed payments and disputes. Respond to disputes in the Stripe dashboard before the deadline.
- **Rollback:** Workers & Pages → Deployments → roll back to the previous version. Database migrations only add, so they work with older versions.

## 10. Day after launch (Claude)

- Run the checks again.
- Confirm the hourly and daily scheduled jobs ran: `/admin/system`, then Cron.
- Confirm the first backup exists.
- Check the Stripe webhook delivery log for failures: Developers → Event destinations.
