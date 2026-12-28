# Deployment

For the order of work on launch day, see `LAUNCH_RUNBOOK.md`.

> **Founder approval required.** Nothing in this repository switches on live payments or paid infrastructure by itself. Before the first production deploy, the founder must approve: (1) the Cloudflare account and plan, (2) Stripe **live** mode keys, (3) the Resend sending domain and plan, and (4) the production domain. Until then, run the site in Stripe **test** mode or with `PAYMENTS_MODE=mock` on a preview deployment.

## 0. Preview site (review before launch)

A preview is a private copy of the platform for the founder to review. It runs on a free `*.workers.dev` address and has its own database (`ala-db-preview`) and file bucket (`ala-files-preview`), separate from production.

- **Password-protected.** Every page asks for a password: any username, with `PREVIEW_PASSWORD` as the password. Nothing is indexed. Until the password secret is set, the site answers 503 and serves nothing.
- **No email is sent.** After you ask for a sign-in link, the page shows it as **Open your sign-in link**. Every email the site would send is listed at `/dev/outbox`.
- **Payments are simulated.** Checkout goes to a test page with a **Pay (test)** button. Stripe is not contacted.
- **Admin → Preview tools** (`/admin/preview`):
  - unlock every lesson, assessment, simulation and the exam for your account;
  - issue yourself a certificate;
  - seed realistic progress;
  - add ten clearly labelled sample members, with payments, subscriptions and enquiries;
  - reset your progress.

Steps (Cloudflare account on the free plan; R2 must be enabled once in the dashboard, which has a free allowance):

```bash
npx cf auth login
```

```bash
ADMIN_EMAILS=you@yourdomain.com npm run deploy:preview
```

```bash
npx cf workers secrets update PREVIEW_PASSWORD --worker academy-legal-assistants-preview --text '<choose a password>'
```

Open the `https://academy-legal-assistants-preview.<your-subdomain>.workers.dev` address that the deploy prints and enter the password. Register with the address you gave in `ADMIN_EMAILS`, then use **Open your sign-in link**. Then go to **Admin → Preview tools**.

To redeploy after changes, run the second command again; the secret persists.

R2 is optional on preview. Without it, profile photo uploads are switched off and certificate PDFs are generated on every request instead of cached. To bind R2, enable it in the dashboard and deploy with `PREVIEW_R2=1`.

Some networks swap the authorization header for Cloudflare's static-asset upload, which makes that step fail with 401. In that case, deploy the preview as two Workers, which is how the current preview is deployed:

1. `ADMIN_EMAILS=admin@example.com npx astro build --mode preview && node scripts/minify-bundle.mjs` (the minify step keeps the Worker, about 2.7 MB gzipped, under the free plan script limit)
2. `node scripts/preview-inline-assets.mjs`: writes a static Worker (`.cloudflare/preview-static/`, about 0.6 MB compressed, holding CSS, JS, fonts and images) and an app entry (`bundle/preview-entry.mjs`) that forwards asset paths to it.
3. `PREVIEW_D1_ID=<ala-db-preview id> node scripts/preview-wrangler.mjs`: writes `.cloudflare/wrangler.preview-static.json` and `.cloudflare/wrangler.preview-app.json`. The app config binds the static Worker as `STATIC`.
4. `npx wrangler deploy -c .cloudflare/wrangler.preview-static.json`, then `npx wrangler deploy -c .cloudflare/wrangler.preview-app.json`.

Splitting keeps each Worker under the free plan's 3 MB limit now that the CPD library is in the app. Production should use the normal asset upload, where it works, on Workers Paid. To remove the preview, delete both Workers (`academy-legal-assistants-preview` and `academy-legal-assistants-preview-static`), the `ala-db-preview` database and the `ala-files-preview` bucket in the dashboard.

### Insights content on the preview

The 40 draft articles and the architecture are imported over the agent API, not bundled into the Worker:

```bash
ALA_BASIC_AUTH=review:<preview password> ALA_AGENT_TOKEN=<token from Admin → Insights → Agents> node scripts/insights-cli.mjs --base https://academy-legal-assistants-preview.<your-subdomain>.workers.dev import
```

Then run `crawl` and `analyse` the same way (see docs/INSIGHTS.md). The Worker bundle is about 2.87 MB gzipped with Insights, close to the free plan's 3 MB limit.

## 1. Prerequisites

- A Cloudflare account. The Workers free plan covers launch-scale traffic, and D1 and R2 also have free allowances. Review current limits before launch.
- A domain (default config: `academyoflegalassistants.com`) on Cloudflare DNS.
- A Stripe account: test mode first, with a separate live-mode approval later.
- A Resend account with a verified sending domain, for example `mail.academyoflegalassistants.com` with SPF/DKIM/DMARC.
- Optional: Cloudflare Turnstile site and secret keys.
- Node 22+ and `npm ci`.

## 2. Configuration

All configuration lives in `cloudflare.config.ts`. Production values are under `vars` and the D1/R2 bindings.

| Variable | Production value | Notes |
|---|---|---|
| `ENVIRONMENT` | `production` | Enables HSTS and Secure cookies, and disables mock payments and the dev outbox |
| `APP_URL` | `https://academyoflegalassistants.com` | Used in emails, Stripe return URLs and credential links |
| `EMAIL_PROVIDER` | `resend` | `log` writes to the outbox only |
| `EMAIL_FROM` | `Academy of Legal Assistants <no-reply@…>` | Must be on the verified domain |
| `PAYMENTS_MODE` | `stripe` | `mock` is refused in production |
| `ADMIN_EMAILS` | comma-separated founder/operator emails | **Change from the placeholder `admin@example.com` before the first deploy** |
| `TURNSTILE_SITE_KEY` | optional | Leave empty to disable |

Secrets (set as Worker secrets, never committed):

| Secret | Purpose |
|---|---|
| `STRIPE_SECRET_KEY` | `sk_test_…` until live mode is approved |
| `STRIPE_WEBHOOK_SECRET` | `whsec_…` from the webhook endpoint |
| `RESEND_API_KEY` | ALA Briefing editions only (transactional email uses Cloudflare Email Service) |
| `RESEND_WEBHOOK_SECRET` | Resend webhook signing secret (bounces and complaints) |
| `TURNSTILE_SECRET_KEY` | Optional |
| `ANALYTICS_SALT` | Random 32+ characters; rotating it resets cookieless visitor hashes |
| `CRON_SECRET` | Random 32+ characters; protects `POST /api/cron` |

Set secrets with the Cloudflare CLI (`npx cf workers secrets update <NAME>`) or in the dashboard under Workers → Settings → Variables and Secrets.

## 3. Resources

The D1 database `ala-db` and R2 bucket `ala-files` are declared in `cloudflare.config.ts` and created on first deploy. Schema migrations run automatically: the first query after a deploy applies any unapplied `migrations/*.sql` and records them in `app_migrations`.

## 4. Build and deploy

```bash
npm ci
npm run validate:content
npm test
npm run build
npx cf deploy --dry-run
npx cf deploy
```

**Bundle size.** The Worker bundle is about 10 MB uncompressed and about 2.35 MB gzipped, because all course content is compiled into it. That is under the Workers Free limit of 3 MB compressed, but with little headroom. If content grows past about 2.8 MB gzipped, move to Workers Paid (10 MB limit), or move lesson bodies to R2 or static assets. `npx cf deploy --dry-run` reports the size.

Then check the deployment:

1. `GET /` returns 200 with security headers, and `GET /robots.txt` and `/sitemap-index.xml` load.
2. Register with an admin email, follow the magic link, and open `/admin/system`. It should show the database as healthy, the migration version and the environment flags.
3. `POST /api/cron` with `Authorization: Bearer <CRON_SECRET>` returns `ok: true` for every job.

## 5. Stripe

1. In **test mode**, create a webhook endpoint at `https://<domain>/api/stripe/webhook` for these events: `checkout.session.completed`, `invoice.paid`, `invoice.payment_failed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `charge.refunded`, `charge.dispute.created`, `charge.dispute.closed`. Put the signing secret in `STRIPE_WEBHOOK_SECRET`.
2. Products and prices are created inline at checkout from the admin-configured prices (`price_data`), so no Stripe catalogue setup is needed. Changing a price in `/admin/settings` affects new checkouts only.
3. Turn on the Customer Portal (Settings → Billing → Customer portal) for cancellation and payment-method updates.
4. Run a test purchase with card `4242 4242 4242 4242`, a subscription, a refund from `/admin/payments`, and a failed payment with card `4000 0000 0000 0341`.
5. **Live mode**, after founder approval only: swap in the live keys and a new live webhook secret, then repeat a low-value purchase and refund.

## 6. Email

Transactional email goes through Cloudflare Email Service (`EMAIL_PROVIDER=cloudflare`, the `EMAIL` binding and `EMAIL_FROM`). ALA Briefing editions go only through Resend: verify the newsletter domain in Resend and set `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET` and `NEWSLETTER_EMAIL_FROM` (see LAUNCH_RUNBOOK step 2.3). The daily cap (`/admin/settings` → limits) prevents runaway sending. Preview every template at `/admin/emails`.

## 7. Rollback

Cloudflare keeps previous Worker versions, so roll back from the dashboard (Workers → Deployments) or the CLI. Migrations are written so they can be added to but not reversed. For data recovery, the daily logical backups are at `backups/YYYY-MM-DD.json.gz` in R2 (35 days are kept). See OPERATIONS.md for how to restore.

## 8. LegalVirtualAssistants.com

This deployment is completely separate. Do not change the LegalVirtualAssistants.com website, its DNS or its hosting as part of deploying the Academy.
