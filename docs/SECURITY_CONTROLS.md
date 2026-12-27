# Security controls aligned with SOC 2 criteria

This document maps the technical controls in the Academy of Legal Assistants platform to the
AICPA Trust Services Criteria (2017, revised points of focus 2022) used in SOC 2 examinations.

**Read this first.** SOC 2 is not a certification that software can hold. It is an attestation
report issued by an independent licensed CPA firm after examining an organisation's controls:
at a point in time (Type I) or operating over a period, usually 3 to 12 months (Type II). The
platform is not SOC 2 compliant, certified or attested, and must not be described that way on the
site, in sales material or in contracts. What follows is a record of the controls the code
provides, which an auditor would test alongside the organisational controls listed in section 3.

Status key: **In place** (existed before December 2026 review) · **Added now** (added in the
December 2026 security review) · **Organisational** (founder to provide; code cannot supply it).

## 1. Control map

### CC6.1 Logical access security

| Control | How the platform implements it | Status |
|---|---|---|
| Passwordless sign-in | Single-use magic links: 256-bit random token (`randomToken(32)`), only the SHA-256 hash stored, 20-minute expiry, claimed atomically with `UPDATE … WHERE used_at IS NULL RETURNING` so a link works once. GET shows a confirmation button so email link scanners cannot consume it. `src/lib/server/auth.ts` (`issueMagicLink`, `consumeMagicLink`), `src/pages/auth/verify.astro` | In place |
| No account enumeration | `/login` shows the same "if an account exists" response whether or not the address is registered; `/register` for an existing address sends a sign-in link with the same response. `src/pages/login.astro`, `src/pages/register.astro` | In place |
| Brute-force limits | Sign-in 15/hour per IP and 5/hour per address; registration 8/hour per IP and 4/hour per address; link verification 30/hour per IP; optional Cloudflare Turnstile. `src/lib/server/security.ts` (`rateLimit`, `limitByIp`, `verifyTurnstile`) | In place |
| Rate-limit keys hold no raw email | Keys containing an email address are stored as a salted hash. `rateLimitKey` in `src/lib/server/security.ts` | Added now |
| Session tokens | 256-bit random cookie value; only its SHA-256 hash is stored in `sessions`; cookie `HttpOnly`, `SameSite=Lax`, `Secure` on production and preview. `createSession`, `sessionCookieOptions` in `src/lib/server/auth.ts` | In place; Secure on preview added now |
| Session lifetime | Members: 30 days idle, 90 days absolute. Administrators: 2 hours idle, 12 hours absolute, so privileged access is re-authenticated at least daily. Expired sessions are deleted on use and by the daily cleanup. `SESSION_POLICY`, `sessionState`, `getSessionUser` in `src/lib/server/auth.ts`; `cleanup` in `src/lib/server/cron.ts` | Added now (previously 30-day rolling only, no absolute limit, same for admins) |
| Session rotation | Signing in revokes any session already held by that browser before issuing a new token. `createSession` | Added now |
| Server-side sign-out | Sign-out deletes the session row, not only the cookie. "Sign out of all devices" on the Account page revokes every session for the account and is audit-logged (`auth.signout_all`). `src/pages/api/auth/logout.ts`, `src/pages/account.astro` | Sign-out in place; all devices added now |
| Suspension and deletion revoke access | Suspending an account deletes its sessions; deleted and suspended accounts cannot sign in or request links. `setUserStatus` in `src/lib/server/admin.ts`, `anonymiseUser` in `src/lib/server/engagement.ts` | In place |
| Authorisation on every route | Every state-changing API route uses `apiUser`/`apiAdmin` (sign-in, role and same-origin check) or a dedicated guard: `apiAffiliate` (`src/components/affiliate/api.ts`), `orgAction` with per-role permissions (`src/pages/api/partner/_shared.ts`), `requireActor` for scoped Insights agent tokens (`src/lib/server/agent-auth.ts`), Stripe signature, CRON_SECRET bearer. Records are always looked up with the signed-in user's id (`WHERE user_id = ?`) or checked against ownership, so a user cannot read another user's assessment, enquiry, certificate PDF, photo or partner data by changing an id; other organisations' ids return 404. | In place (reviewed December 2026; no IDOR found) |
| Least privilege for machine access | Insights agent tokens are scoped, hashed, expiring, revocable and rate-limited; the reports API token is compared in constant time. `src/lib/server/agent-auth.ts`, `src/pages/api/admin/partners/report.ts` | In place |
| Test aids absent from production | `/api/dev/*` and `/dev/*` return 404 in production at the middleware, in addition to each route's own check; mock payments cannot run in production. `src/middleware.ts`, `paymentsMode` in `src/lib/server/payments.ts` | In place |
| Preview site gated | Preview deployments require HTTP Basic auth (constant-time comparison) and refuse to serve without a password. `previewGate` in `src/middleware.ts` | In place; constant-time compare added now |
| Multi-factor authentication for administrators | Magic-link email is a single factor. See section 2. | **Organisational / founder decision** |

### CC6.2 and CC6.3 User provisioning, change and removal

| Control | How the platform implements it | Status |
|---|---|---|
| Administrator provisioning | Administrators are the addresses in `ADMIN_EMAILS` (set at deploy; the production build refuses the placeholder) or users promoted in Admin → Users. Every role change is audit-logged (`admin.user_role`). `cloudflare.config.ts`, `syncAdminRole` in `src/lib/server/auth.ts`, `setUserRole` in `src/lib/server/admin.ts` | In place |
| Removal | Demote or suspend in Admin → Users (suspension revokes sessions immediately). An address that stays in `ADMIN_EMAILS` is re-promoted at its next sign-in, so removing an administrator also means removing the address from `ADMIN_EMAILS` and redeploying. | In place (procedure: organisational) |
| Self-protection | Administrators cannot change their own role or status, and an administrator account cannot self-delete. `src/lib/server/admin.ts`, `src/pages/api/account/delete.ts` | In place |
| Periodic access review | Admin → Users filtered by role lists every administrator. The review itself, and its record, are organisational. | **Organisational** |

### CC6.6 Protection against external threats

| Control | How the platform implements it | Status |
|---|---|---|
| CSRF | Astro `security.checkOrigin` refuses cross-site form posts; `sameOrigin()` checks `Origin` / `Sec-Fetch-Site` on every state-changing JSON request. `astro.config.mjs`, `src/lib/web/http.ts` | In place |
| Security headers | CSP (`default-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`, form targets limited to self and Stripe), `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`, HSTS in production. `src/middleware.ts` | In place; HSTS on all responses added now |
| Caching of personal data | Signed-in and private pages: `Cache-Control: private, no-store`. API responses default to `no-store`. | Pages in place; API default added now |
| Open redirects | `safeRedirect` accepts only same-site paths and refuses control characters (browsers strip tabs/newlines, which turned `/\t/evil.example` into an off-site redirect), backslashes and anything that resolves to another origin. Referral destinations use an allow-list. `src/lib/server/security.ts`, `safeDestination` in `src/lib/engine/commission.ts` | Hardened now; preferences `_redirect` fixed now (`src/pages/api/account/preferences.ts`) |
| Output encoding / XSS | Astro escapes all interpolated values. Member-written content (profiles, enquiries) is rendered as text. Course and Insights Markdown escapes raw HTML (`src/lib/web/workmd.ts`, `inlineMd` in `src/lib/server/insights-render.ts`). | In place |
| Input limits | JSON bodies capped at 200 KB; webhook 1 MB; photos 8 MB request cap and settings limit; text fields trimmed and length-limited with `clean()`. | In place |
| Uploads | Profile photos: type decided by magic bytes (JPEG/PNG/WebP only), random object keys, served only when the profile is public or to the owner/admin. `src/lib/server/media.ts` | In place |
| Public form abuse | Contact, enquiries, newsletter, partnership enquiries, affiliate applications, registration: same-origin, per-IP (and per-address) rate limits, honeypots, Turnstile when configured. Consent endpoint rate-limited. | In place; consent limit and explicit same-origin check on directory enquiries added now |
| Webhooks | Stripe signature verified (HMAC-SHA256, constant-time, 5-minute replay window) before parsing; events idempotent by event id. `verifyStripeSignature` in `src/lib/server/payments.ts`, `src/pages/api/stripe/webhook.ts` | In place |
| Network edge | Cloudflare provides TLS termination and DDoS mitigation. A WAF rule set and rate-limiting rules at the edge are a Cloudflare dashboard setting. | **Organisational** (configure and evidence) |

### CC6.7 Data in transit

| Control | Implementation | Status |
|---|---|---|
| TLS everywhere | Cloudflare serves the site over HTTPS only; HSTS (1 year, subdomains); `Secure` cookies; Stripe, Resend and Turnstile are called over HTTPS. | In place |
| HSTS preload | Adding `preload` and submitting the domain is a one-way decision. | Founder decision |

### CC6.8 Malicious software and unauthorised code

| Control | Implementation | Status |
|---|---|---|
| No runtime third-party scripts | CSP allows scripts only from the site and Cloudflare Turnstile. No analytics or advertising tags; analytics is first-party. | In place |
| Dependency review | `npm audit --omit=dev` (December 2026): 2 high, 4 moderate, all transitive through `svgo` (css-select, css-what, domutils) used by Astro for build-time SVG processing of first-party files. The only offered fix downgrades Astro to 5.x, so none was applied. Re-check on each Astro release. | Reviewed; monitor |
| Inline script CSP | CSP still permits `'unsafe-inline'` scripts. Moving to nonces or hashes would remove the main remaining XSS amplifier. | Recommended |

### CC7.1 to CC7.4 Monitoring, detection and incident response

| Control | Implementation | Status |
|---|---|---|
| Audit log | `audit_log` records actor, action, target, detail and a hashed IP for registration, account changes, data exports, deletions, every admin mutation (users, payments/refunds, discounts, settings, certificates, partners, payouts, Insights), agent token use, report API access. Viewable at Admin → Audit and per user. `audit()` in `src/lib/server/security.ts` | In place |
| Admin access to personal data | Opening a person's record (Admin → Users → user), an affiliate's record, or a stored email is logged (`admin.user_viewed`, `admin.affiliate_viewed`, `admin.email_viewed`), at most once per admin, record and hour. `auditAccess` in `src/lib/server/security.ts` | Added now |
| Impersonation | Not available by design. | In place |
| Alerts | `raiseAlert` records operational and security alerts (webhook failures, email failures, email cap, unusual traffic, data-protection requests older than 21 days, security reports from the contact form) and emails administrators about critical ones. Admin → System. `src/lib/server/cron.ts`, `src/pages/api/contact.ts` | In place |
| Logging hygiene | Server logs carry error objects only; no emails, tokens or bodies are logged. Pageview analytics records paths without query strings. | Reviewed |
| Log retention and external log store | `audit_log` is kept indefinitely in D1 and in daily backups. Shipping logs to an external, append-only store (Cloudflare Logpush) and defining retention is organisational. | **Organisational** |
| Incident response | The contact form has a "security" category that raises a critical alert. A written incident response plan, roles, breach notification (ICO within 72 hours under UK GDPR) and test exercises are organisational. | **Organisational** |

### CC8.1 Change management

| Control | Implementation | Status |
|---|---|---|
| Version control | All code and migrations in git; migrations are ordered and recorded in `app_migrations` (`src/lib/server/db.ts`). | In place |
| Automated tests | Vitest unit tests (`tests/unit`, including `security.test.ts` for redirect, session-policy, redaction, rate-key and same-origin controls) and Playwright end-to-end journeys (`tests/e2e`). | In place; security tests added now |
| Separate environments | Development (local), preview (password-protected, own database, mock payments) and production (`cloudflare.config.ts`). Production deploys need founder approval. | In place |
| CI, branch protection, peer review | No CI workflow is in the repository. An auditor expects tests to run on every change and production changes to be reviewed and approved by someone other than the author (or a documented compensating control for a one-person team). | **Organisational** (add CI and branch protection) |

### C1 Confidentiality

| Control | Implementation | Status |
|---|---|---|
| Secrets | Stripe, Resend, Turnstile, analytics salt, cron and reports tokens are Cloudflare secrets (`cloudflare.config.ts`); `.dev.vars` is git-ignored. No secret is in the repository. | In place |
| Sign-in links not readable by staff | Once an email is handed to Resend, the stored outbox copy has its `/auth/verify?token=` value replaced with `[redacted]`, so administrators and backups cannot use someone else's sign-in or invitation link (invitation links last up to 14 days). `redactForOutbox` in `src/lib/server/email.ts` | Added now |
| Member contact details | Members' email and phone are never published; enquiries route through the platform. | In place |
| Card data | Payments use Stripe Checkout and the Stripe Billing portal (hosted by Stripe). The platform never receives, stores or logs card numbers or security codes; it stores Stripe customer, subscription, payment-intent and charge ids, amounts and status. This keeps card handling within PCI DSS SAQ A scope. Affiliate payout references accept only the last 4 digits of an account and last 2 of a sort code and refuse long digit strings. `src/lib/server/payments.ts`, `src/pages/api/affiliate/settings.ts` | In place (verified: no PAN/CVC fields anywhere in the code) |
| Encryption at rest | D1 and R2 data, including backups, are encrypted at rest by Cloudflare. Backups are not additionally encrypted by the application. | In place (provider) |
| Backups | Daily logical backup of business tables (users, payments, enrolments, certificates, profiles, enquiries, support requests, consent records, audit log and others) to R2 as gzipped JSON; the newest 35 are kept. Restore testing is organisational. `backup` in `src/lib/server/cron.ts` | In place; restore test organisational |

### P-series Privacy (UK GDPR)

| Control | Implementation | Status |
|---|---|---|
| Notice and consent | Privacy notice, cookies page, consent banner (analytics only with consent; `consent_records` keeps a record); marketing email only with recorded consent and one-click unsubscribe. | In place |
| Access and portability | Account → Download my data (JSON), rate-limited and audit-logged. `src/pages/api/account/export.ts`, `exportUserData` in `src/lib/server/engagement.ts` | In place |
| Erasure | Account → Delete account anonymises the person (name, email, profile, photo, accommodation note, pseudonym), revokes sessions and login links, cancels an active membership and opens a data-request record for follow-up. Payment and credential records are kept for accounting and verification integrity. `src/pages/api/account/delete.ts`, `anonymiseUser` | In place |
| Retention | Login links 1 day after expiry; sessions per policy; rate-limit rows 2 days; analytics 400 days (setting); email bodies 90 days; enquiry contents 2 years. `cleanup` in `src/lib/server/cron.ts` | In place |
| Data-request deadlines | Open data-protection requests older than 21 days raise a critical alert. | In place |

**Personal data inventory (D1 unless stated).** `users` (email, name, preferences, optional exam-accommodation note, which may reveal health information and should be treated as special category data); `profiles` (directory details, bio, location, employment, photo key; photos in R2); `sessions` (hashed token, user agent); `login_tokens` (email, name); `enquiries` and `partner_enquiries` (enquirer name, email, phone, message); `support_requests` (name, email, message); `email_outbox` (recipient, subject, body for 90 days); `partners` (affiliate name, website, payout reference: holder, bank, last 4 digits); `newsletter_subscribers`; `research_responses`; `consent_records`; `analytics_events` (user id or pseudonymous visitor hash, path, external referrer); `audit_log` (actor, target, hashed IP); `payments`, `subscriptions`, `enrolments` (Stripe ids and amounts, no card data); learning records (progress, answers, assessments, certificates).

**Known gaps for a founder decision.**
- Deletion leaves the person's old address in `email_outbox.to_email` and in any `newsletter_subscribers` row, and their data stays in backups for up to 35 days. Consider scrubbing `email_outbox` and newsletter rows on deletion and stating the 35-day backup window in the privacy notice.
- `audit_log` and `support_requests` have no retention limit.
- The exam-accommodation note is free text: consider whether it needs to be collected at all.

## 2. Multi-factor authentication for administrators

SOC 2 auditors normally expect MFA for privileged and remote access. Options, in order of preference:

1. **Cloudflare Access in front of `/admin*` and `/api/admin*`** (Zero Trust, free for up to 50 users). Administrators authenticate with an identity provider that enforces MFA (for example Google Workspace with 2-step verification or a hardware key) before the request reaches the Worker. No code change; Access logs every login. Exclude nothing else. The Insights agent API (`/api/insights/v1/*`) uses bearer tokens and stays outside Access.
2. **TOTP in the application** for accounts with role `admin`: enrol a secret, require a 6-digit code after the magic link, mark the session as MFA-verified. Needs a migration, an enrolment and challenge page, recovery codes and changes to the admin end-to-end tests. Not implemented in this review because it is not small enough to add safely alongside other work; the 12-hour admin session limit reduces exposure in the meantime.

## 3. What only the organisation can provide

Code supplies technical controls. A SOC 2 examination also tests the organisation that runs them:

- **Policies**: information security, acceptable use, access control, change management, data classification and retention, backup and recovery, vendor management, incident response, business continuity, each approved and reviewed at least annually.
- **Risk assessment**: a documented annual assessment of threats, likelihood and impact, with a risk register and treatment decisions.
- **Vendor management**: an inventory of subprocessors and their SOC 2 or ISO 27001 reports, reviewed annually: Cloudflare (hosting, D1, R2), Stripe (payments; also PCI DSS Level 1 AOC), Resend (email), and any identity provider, with data processing agreements in place.
- **People**: onboarding and offboarding checklists (including removal from `ADMIN_EMAILS`, Cloudflare, Stripe, Resend and GitHub), background checks where lawful, confidentiality agreements, and security awareness training on joining and annually.
- **Access reviews**: quarterly review of administrator accounts, Cloudflare/Stripe/Resend/GitHub accounts and agent tokens, with evidence kept.
- **MFA on every operator account**: Cloudflare, Stripe, Resend, GitHub, domain registrar and email.
- **Incident response**: a written plan with roles, a breach-notification procedure (ICO within 72 hours where required), and at least one tabletop exercise a year with a record.
- **Business continuity**: a tested restore from the R2 backups, with the result recorded.
- **Change management evidence**: CI running tests on every change, branch protection and recorded approval of production deploys.
- **The examination itself**: engaging a licensed CPA firm. A **Type I** report describes the controls at a point in time; a **Type II** report tests that they operated effectively over a period (commonly 3 to 12 months), which is what most enterprise customers ask for. Many organisations first run a readiness assessment. Until a report is issued, describe the position as "security controls aligned with SOC 2 criteria", never as compliance or certification.

## 4. Review log

**27 December 2026: code review before launch.** Four independent reviews covered access control, payments, injection and output handling, and runtime robustness. Every page was crawled as a visitor, a learner and an administrator, and the API was fuzzed.

**Fixed**
- **Assessments:**
  - Concurrent exam starts are limited to one open attempt (unique index).
  - An expired paper no longer gets round the eligibility checks.
  - Simulation rubrics that name option ids are withheld until the debrief.
  - Answers are recorded once per submitted paper.
- **Payments:**
  - A duplicate enrolment payment is refunded automatically.
  - Stripe refunds and disputes match instalment invoices.
  - A lost chargeback ends the enrolment.
  - An instalment plan cancelled early puts the exam on hold.
  - Stuck webhook events are retried.
  - Use of a 100% discount code is claimed atomically.
- **Abuse:**
  - Members cannot use their own profile's enquiry form to send email.
  - The affiliate application no longer reveals whether an account exists.
- **Output:**
  - Course Markdown links are limited to safe schemes.
  - Partner asset SVGs send a CSP.
  - Admin resource downloads are served as attachments.
  - The newsletter CSV neutralises formulas.
- **Robustness:**
  - Long search text no longer causes a 500.
  - Malformed request bodies get a 400 or 413.
  - Cron jobs carry on past a failing row.
  - Failed newsletter sends are retried.
  - Month arithmetic clamps to the end of the month.

**Accepted or open**
- **CSP:** it still allows `'unsafe-inline'` for scripts. No injection point was found, and per-request nonces are recommended work.
- **Dependencies:** `npm audit` reports issues in svgo, css-select and domutils. Astro uses these only at build time, never on user input. The suggested fix downgrades Astro, so it is not applied.
- **Self-referral:** an affiliate using a second account is limited only by the commission holding period. Review referrals by hand before payouts.
- **Logical backup:** it still builds the dump in memory. D1 Time Travel is the primary restore path; move the logical backup to streamed or per-table objects as the data grows.
