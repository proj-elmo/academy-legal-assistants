# Architecture

## Principles

1. **Zero runtime AI.** Every lesson, question, explanation, simulation, rubric and email is authored ahead of time and stored in `content/`. Marking, adaptivity and feedback are deterministic code. No model API is called at runtime, so the marginal cost per learner is close to zero and behaviour is reproducible.
2. **Serverless with no idle cost.** One Cloudflare Worker serves every page and API. D1 (SQLite) holds state, R2 holds files and backups, and a daily cron trigger runs maintenance. There are no servers, containers or per-seat licences.
3. **Content as code.** Course content is version-controlled JSON and Markdown, checked by `scripts/validate-content.mjs` and by the content-integrity unit tests, and compiled into the Worker bundle. Admins can switch individual questions or simulations off at runtime through `content_overrides` without redeploying.
4. **Server authority.** Correct answers for graded papers (module assessments, the final exam and revalidation) never leave the server. The client receives a stripped paper. The server stores each attempt with its seed and draw, marks it, and enforces timing.
5. **Independent status attributes.** Enrolment, certification (`certificates`), subscription (`subscriptions`) and verification validity (`verifications`) are stored separately. `getMemberStatus()` combines them, and the directory tier is a denormalised cache refreshed whenever any of them changes and again daily.

## Runtime topology

```
Browser ──HTTPS──▶ Cloudflare Worker (Astro SSR, src/worker.ts)
                     ├── middleware: session → consent → security headers → first-party analytics
                     ├── pages (src/pages) and JSON APIs (src/pages/api)
                     ├── D1  (binding DB)     — all relational state, migrations applied on first query
                     ├── R2  (binding FILES)  — profile photos, cached certificate PDFs, daily backups
                     ├── Stripe REST          — Checkout, Billing, Customer Portal, webhooks (signature-verified)
                     ├── Resend REST          — transactional email (log-only outbox in dev/test)
                     └── Turnstile (optional) — bot protection on public forms
Cron trigger (17 3 * * *) ──▶ scheduled() → runScheduled(): cleanup, reconcile, tiers, cpd, reminders, backup, health
```

## Source layout

| Path | Responsibility |
|---|---|
| `content/` | Course, modules, lessons, questions, daily items, firms, simulations, revalidation bank, resources, achievements |
| `src/lib/content` | Typed registry: eager module metadata, lazily imported lessons/questions/simulations |
| `src/lib/engine` | Pure, isomorphic logic: `scoring.ts` (questions, 10 activity kinds, 11 simulation task kinds), `srs.ts` |
| `src/lib/server/db.ts` | D1 access, embedded migrator (`migrations/*.sql` → `app_migrations`) |
| `src/lib/server/auth.ts` | Passwordless magic links (hashed, single-use, 20 min), hashed session cookies (30-day rolling) |
| `src/lib/server/learning.ts` | XP (unique per source), levels, streaks with freezes, weekly goals, SRS, mastery, path locking, recommendations, revision builder, daily challenge, achievements, leaderboard |
| `src/lib/server/assessment.ts` | Stratified paper drawing, stripped client papers, autosave, server marking, competency reports, eligibility and cooldowns |
| `src/lib/server/simulation.ts` | Seeded variable substitution, relative dates, answer-stripped workspace view, scoring and feedback |
| `src/lib/server/certification.ts` | Credential IDs, certificate PDF (pdf-lib), QR, badges, LinkedIn URLs |
| `src/lib/server/payments.ts` | Stripe REST client, mock provider, idempotent fulfilment, webhooks, refunds, reconciliation |
| `src/lib/server/directory.ts` | Profiles, entitlement filtering, search |
| `src/lib/engine/cpd-period.ts` | Pure annual certification-period and CPD-requirement rules (renew, lapse, reinstate, reminders) |
| `src/lib/server/cpd.ts` | CPD access, unit completion, certification state machine, CPD dashboard data, daily CPD job |
| `src/lib/server/revalidation.ts` | Deprecated shim (annual revalidation was replaced by CPD) |
| `src/lib/server/cron.ts` | Scheduled jobs |
| `src/lib/server/email.ts` | Branded templates, admin overrides, suppression, daily cap, outbox log |
| `src/lib/server/settings.ts` | Defaults in code and DB overrides (pricing, thresholds, entitlements, copy, limits) |
| `src/lib/server/security.ts` | Rate limiting (D1 fixed window), Turnstile, audit log, alerts, input cleaning |
| `src/middleware.ts` | Session, consent, CSP and security headers, no-store and noindex for private pages, pageview analytics |
| `src/layouts` | `Base` (public), `App` (learner, with focus mode), `Admin` |

## Key flows

**Registration and sign-in.** The user submits `/register` (honeypot, Turnstile, IP and email rate limits). A token is emailed, and only its SHA-256 hash is stored. The link opens a confirmation page, and the token is consumed only when the user presses Continue, so mail scanners cannot use it up. The token is claimed atomically (`UPDATE … RETURNING`), the account is created when the link is used for the first time, and a session cookie is set (HttpOnly, SameSite=Lax, Secure in production). Sign-in to an address with no account shows the same response as a real one, so the form cannot be used to discover accounts.

**Purchase.** `/checkout/enrol` sends the user to Stripe Checkout (or to `/checkout/test` in mock mode). The `checkout.session.completed` webhook triggers `fulfilEnrolment`, which is idempotent on the provider reference and the event ID. A 100% discount fulfils directly. Refunds come in through `charge.refunded` or the admin, and a full refund marks the enrolment as refunded.

**Learning.** Lessons are rendered on the server. Activities are scored in the browser for instant feedback and scored again on the server from the stored content for the record. XP is written to `xp_events` with `UNIQUE(user_id, source_type, source_id)`, so nothing can be earned twice.

**Assessment.** `startAssessment` draws a paper stratified by competency and difficulty, preferring questions the learner has not seen. The draw, seed and deadline are stored on the attempt, and only the stripped paper reaches the client. Submission marks it on the server and allows a 90-second grace period after the deadline. Module results include a question-by-question review; exam and revalidation results show competency feedback only.

**Certification.** Passing the exam calls `issueCertificate`, which checks eligibility again, creates a credential ID in the form `ALA-YYYY-XXXX-XXXX` and sets up verification. The PDF is generated once and cached in R2. `/verify/<id>` shows the credential's live status.

**Annual CPD and active certification.** The earned qualification (`certificates`) is permanent. "Active ALA Certified" status needs a valid certificate, an active membership (`subscriptions`, including the `included` months of ALA Complete) and a current annual certification period (`verifications.valid_from/valid_until`, history in `certification_periods`). The first period starts at certification. Each period requires `settings.cpd.unitsRequired` distinct CPD units passed within it (`cpd_completions`, written when a `cpd` assessment is passed). The daily job renews a period that ended with the requirement met and membership active, lapses it otherwise, reinstates lapsed members who have an active membership and enough units in the last twelve months (also checked on every CPD pass), and sends reminders before the end. The CPD programme is an internal Academy standard, not externally accredited.

## Data model (summary)

Accounts: `users`, `sessions`, `login_tokens`. Commerce: `enrolments`, `payments`, `payment_events`, `subscriptions`, `discount_codes`. Learning: `lesson_progress`, `activity_results`, `question_attempts`, `srs_items`, `xp_events`, `activity_days`, `user_achievements`, `daily_results`, `assessments`, `sim_attempts`. Credentials: `certificates`, `verifications`, `revalidations`. Directory: `profiles`, `enquiries`. Operations: `settings`, `content_overrides`, `email_outbox`, `notifications_sent`, `audit_log`, `alerts`, `support_requests`, `analytics_events`, `consent_records`, `backups`, `usage_counters`, `rate_limits`, `app_migrations`. See `migrations/0001_initial.sql`.

## Security

- CSP with `frame-ancestors 'none'`, `object-src 'none'`, and form actions restricted to self and Stripe. HSTS in production, plus nosniff, `Referrer-Policy` and `Permissions-Policy`.
- Origin checks: Astro `checkOrigin` for form posts, and `sameOrigin()` for JSON APIs through `apiUser` and `apiAdmin`.
- RBAC: `user` or `admin` role. Admin access is bootstrapped from the `ADMIN_EMAILS` variable, and every admin change is audited.
- Rate limits on registration, sign-in, link verification, enquiries and contact. Optional Turnstile and honeypots.
- Secrets live only in Worker secrets and are never written to the DB, logs or the admin UI.
- Personal data: contact details are never published, and enquiries are routed through the platform. Email bodies are deleted from the outbox after 90 days, enquiry contents are deleted after 2 years, and analytics are kept only for the configured retention period.

## Cost controls

- Free-tier-friendly design: a single Worker, D1, R2 and one cron trigger.
- Safeguards:
  - a daily email cap, enforced in code;
  - an alert when email volume exceeds 80% of the cap;
  - an alert on unusual traffic;
  - certificate PDFs cached in R2, never regenerated;
  - no image transformation service;
  - fonts served from the site itself.
- Live payments and any paid infrastructure need the founder's approval (see DEPLOYMENT.md).
