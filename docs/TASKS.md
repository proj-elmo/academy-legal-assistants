# Tasks

Status of the build against the master brief. "Done" means built, tested, and committed on `claude/dazzling-mccarthy-826tcb`.

## Done

- **Platform**
  - Astro 7 SSR on Cloudflare Workers, D1 (embedded migrator) and R2.
  - Passwordless magic-link auth, sessions and consent.
  - Security headers, rate limiting, same-origin enforcement, and production guards on dev routes.
- **Public site**: all 20 required pages, with SEO metadata, JSON-LD and a sitemap.
- **Content**
  - 20 modules, 137 lessons and 1,168 questions (420 practice, 318 assessment, 430 exam).
  - 521 flashcards, 176 daily items, 118 diagrams and 179 interactive activities.
  - 42 simulations across 6 fictional firms, 176 revalidation questions, 41 resources and 45 achievements.
  - About 59 hours of lessons and 23 hours of simulations. See `CURRICULUM.md` and `CONTENT_INVENTORY.md`.
- **Learning**
  - Pathway locking and lesson player.
  - XP, levels, streaks and achievements; competency mastery; SM-2 spaced repetition.
  - Revision sessions, flashcards, a daily challenge and an optional leaderboard. Focus mode.
- **Assessment**
  - Module assessments and a 100-question final exam, drawn by blueprint and marked server-side.
  - Autosave, timer with grace period, cooldowns, accommodations, and audited admin resets.
- **Simulations**: workspace with documents, inbox and tasks, deterministic marking and a debrief.
- **Certification**
  - Credential ID, certificate PDF, public verification page, SVG badge with QR code, and a LinkedIn add-to-profile link.
  - Certification, subscription and verification validity are independent attributes.
- **Free lesson** ("Your First Day at a Law Firm", `/first-day`)
  - Anonymous, no sign-up: floor plan, inbox triage, letter check, branching phone call, knowledge check, XP, badges and a competency report.
  - Marked server-side; anonymous progress is claimed into the account on registration.
  - Ends with the free account offer, an illustrative certified-profile preview and the two products.
- **Products and funnel**
  - ALA Certification and ALA Complete (recommended). Complete is payable upfront or in three interest-free instalments and includes the first 12 months of membership and CPD from certification.
  - Consented follow-ups, abandoned-checkout recovery and a first-party acquisition funnel (free lesson to purchase, instalment vs upfront, revenue per visitor) in Admin → Analytics.
- **Annual CPD and active certification** (replaces revalidation)
  - 60 original CPD units (773 questions) with interactive graphics, exercises, scenarios and auto-marked assessments; a gamified dashboard and a downloadable CPD record.
  - Active ALA Certified status needs an active membership and 4 units in each annual period. Each unit counts once, in the period of its first pass.
  - Automatic period renewal, 90/30/7-day reminders, a 3-day renewal-pending grace, lapse, badge expiry and instant reinstatement. The earned qualification is always kept separate from current active status.
- **Directory**
  - Free, certified and active tiers with entitlements set in the admin.
  - Search and filters, and photo upload to R2.
  - Enquiries routed through the platform inbox; contact details are never published.
- **Payments**: Stripe Checkout, Portal and webhooks over REST, with a mock mode for development.
  - Refunds are reflected in the enrolment.
  - **Live payments are not activated.**
- **Email**: 14+ templates sent through Resend, or log-only in development. Unsubscribe, List-Unsubscribe, and a daily cap with an alert.
- **Admin**
  - Dashboard, users, payments, content overrides, settings (all prices and thresholds), directory moderation and enquiries.
  - Revalidation, announcements, analytics, audit log, system health and CSV exports.
- **Autonomy**: daily cron for cleanup, Stripe reconciliation, tiers, revalidation, reminders, R2 backup and health alerts to admins.
- **Affiliate programme and partnerships**: see `AFFILIATES.md`.
  - Public pages: `/affiliates` (with calculator, draft terms and guidelines) and `/partnerships` (live platform figures, embedded exercise, enquiry form).
  - Affiliate accounts: application, verification and risk-based approval; the affiliate dashboard with links, QR codes, codes, analytics, ledger, statements and resources.
  - Organisation accounts: roles, co-branded `/partners/<slug>` pages, group licences, access codes and consent-based progress.
  - Money and administration:
    - first-party attribution;
    - an append-only commission ledger fed by payments, instalments, refunds and disputes;
    - payout batches with CSV export;
    - the admin area, commercial intelligence and the reports API.
- **Testing**: validator, typecheck, 487 unit tests, 82 e2e tests, link crawl and responsive checks. See `TESTING.md`.
- **Docs**: MASTER_PLAN, ARCHITECTURE, PRODUCT_REQUIREMENTS, DESIGN_SYSTEM, CURRICULUM, CONTENT_INVENTORY, FEATURE_MATRIX, TESTING, DEPLOYMENT, OPERATIONS, CONTENT_REVIEW_NOTES and CLAUDE.md.

- **ALA Insights** (editorial platform): flat `/insights` and `/insights/[slug]` URLs; library search, filters and sorting with shareable query strings; 12 article formats; embeds (exercises scored on the server, charts, timelines, process diagrams, annotated documents, Q&A); RSS and an Insights sitemap; the ALA Briefing newsletter (double opt-in, consent records, preferences, campaigns sent in capped batches); research surveys (anonymous, aggregate only, publication gated on the minimum number of responses); editorial CMS (statuses, checks with recorded exceptions, revisions, scheduling, slug redirects that need approval, taxonomy, authors, image library with licence metadata, calendar, curation); SEO intelligence (registry, topical map, potential conflicts, link graph and audit, recommendations, bidirectional link amendments queued for approval, editorial analytics with documented attribution limits, CSV exports); agent API v1 and `scripts/insights-cli.mjs`; architecture in `content/insights/architecture.json` and `docs/SEMANTIC_ARCHITECTURE.md`; 40 draft articles in `content/insights/articles/` (status fact-check, not published). See `docs/INSIGHTS.md`.

## Needs founder input before launch

0. **Affiliate programme**: legal review of `docs/legal/*` (all drafts), the commercial terms in settings (25/30/35%, £50, 30 days, 5th of the month, 5% and 10% codes), the self-billing VAT approach, and whether to adopt Stripe Connect later. Payouts are manual bank transfers and nothing is paid automatically.

1. **Legal entity details** (company name, number and address), the **ICO registration number** and the **VAT position**. Placeholders read `[to be confirmed]` on Terms, Privacy and Refunds.
2. **Lawyer review**:
   - Terms, Refunds (Consumer Contracts Regulations 2013 and the digital-content waiver; DMCC Act 2024 subscription rules), Privacy and data retention.
   - The wording of the revalidation commitment and of subscription cancellation.
3. **Qualified human review of course content**, starting with `CONTENT_REVIEW_NOTES.md`. Content was AI-drafted and automatically checked, and must not be described publicly as independently reviewed until it has been.
4. **Gill Sans Nova web licence.** Confirm the Monotype licence covers web embedding at the expected pageviews, or switch `--sans` to a free face.
5. **Accounts and costs**:
   - The Cloudflare plan: with the CPD library the app is close to the 3 MB free Worker limit, so production will likely need Workers Paid (about $5 a month). The preview stays on the free plan by splitting into two Workers.
   - The Resend domain and DNS.
   - Stripe test mode, then live mode. **Do not switch to live mode without approval.**
6. **Settings**: `ADMIN_EMAILS`, the secrets in `.dev.vars.example` (`RESEND_API_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `ANALYTICS_SALT`, `CRON_SECRET`) and the Turnstile keys (optional).
7. **Trade mark checks** on the name and emblem.
8. **Instalments and subscriptions**:
   - The consumer credit position of three interest-free instalments, and the instalment wording in Terms and Refunds.
   - Whether a refund after certifying revokes the certificate, and whether deleting an account cancels an outstanding instalment plan.
   - DMCC Act subscription rules for the post-included £9.99/£99 membership (renewal notices, easy cancellation).
   - The instalment flow was exercised with Stripe test clocks on the preview (26 December 2026).
9. **Marketing and pricing copy**:
   - PECR wording for the unticked marketing-consent box on registration.
   - The comparison line on the pricing page (Certification plus a separately bought year of membership against ALA Complete). Keep it only if both prices are genuinely offered.
   - Checkout pre-selects Certification unless the link asks for Complete: confirm, or default to Complete.
   - Whether discount codes apply to both products.
10. **CPD content review**: the 60 units were AI-drafted and automatically checked; see the "CPD library" section of `CONTENT_REVIEW_NOTES.md`. Because a unit counts only once, plan new units (`cpd-061` onwards) each year.

- **Insights:** confirm each article's sources and `factCheck` items, then approve and publish; record decisions on open potential conflicts; decide on Workers Paid for production editorial use and Resend volume for ALA Briefing (defaults: 40 per batch, 80 per day).

## After launch

- **Tighten the Content Security Policy** (agreed with the founder on 27 December 2026; target within the first few weeks after launch, or sooner if a firm sends a security questionnaire). Replace `'unsafe-inline'` in `script-src` (`src/middleware.ts`) with a per-request nonce added to every inline `<script>` (layouts, consent banner, navigation, lessons, quizzes, simulations, admin tools). Run the full e2e suite and check the preview before releasing: any script without the nonce stops working. About half a day. See `SECURITY_CONTROLS.md` §4.

## Known limitations and possible follow-ups

- Leaderboard pseudonyms are not checked for uniqueness. Two learners can choose the same display name.
- Exam "flag for review" marks are kept in the browser only, so they do not follow a learner to another device. Answers themselves are saved server-side.
- The Stripe webhook path was exercised end to end in test mode on the preview on 26 December 2026, including later instalments and renewals through Stripe test clocks (`POST /api/admin/stripe-test-clock`, test keys only). Repeat a low-value live purchase and refund at launch (see `LAUNCH_RUNBOOK.md` step 8).
- Screen-reader testing on real assistive technology is still to do (see `TESTING.md` §7).
- **Insights:** article sources were confirmed through search results, not by opening the pages, because the build environment could not reach the official sites. Editor and contributor roles are recorded, but only administrators can use the Insights admin so far. Image variants are produced offline. The cover SVG font subset lacks ' : ? ! characters. In-Worker "crawl now" is unverified (use the CLI).

