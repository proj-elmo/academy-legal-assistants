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
- **Active Verification**: monthly or annual subscription, annual revalidation with invite, reminder and expiry emails, and verification history.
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
- **Testing**: validator, typecheck, 414 unit tests, 41 e2e tests, link crawl and responsive checks. See `TESTING.md`.
- **Docs**: MASTER_PLAN, ARCHITECTURE, PRODUCT_REQUIREMENTS, DESIGN_SYSTEM, CURRICULUM, CONTENT_INVENTORY, FEATURE_MATRIX, TESTING, DEPLOYMENT, OPERATIONS, CONTENT_REVIEW_NOTES and CLAUDE.md.

## Needs founder input before launch

1. **Legal entity details** (company name, number and address), the **ICO registration number** and the **VAT position**. Placeholders read `[to be confirmed]` on Terms, Privacy and Refunds.
2. **Lawyer review**:
   - Terms, Refunds (Consumer Contracts Regulations 2013 and the digital-content waiver; DMCC Act 2024 subscription rules), Privacy and data retention.
   - The wording of the revalidation commitment and of subscription cancellation.
3. **Qualified human review of course content**, starting with `CONTENT_REVIEW_NOTES.md`. Content was AI-drafted and automatically checked, and must not be described publicly as independently reviewed until it has been.
4. **Gill Sans Nova web licence.** Confirm the Monotype licence covers web embedding at the expected pageviews, or switch `--sans` to a free face.
5. **Accounts and costs**:
   - The Cloudflare plan: the bundle is about 2.35 MB gzipped, close to the 3 MB free limit.
   - The Resend domain and DNS.
   - Stripe test mode, then live mode. **Do not switch to live mode without approval.**
6. **Settings**: `ADMIN_EMAILS`, the secrets in `.dev.vars.example` (`RESEND_API_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `ANALYTICS_SALT`, `CRON_SECRET`) and the Turnstile keys (optional).
7. **Trade mark checks** on the name and emblem.

## Known limitations and possible follow-ups

- Leaderboard pseudonyms are not checked for uniqueness. Two learners can choose the same display name.
- Exam "flag for review" marks are kept in the browser only, so they do not follow a learner to another device. Answers themselves are saved server-side.
- The Stripe webhook path is covered by code review and mock mode only. Exercise it with `stripe listen` in test mode before launch.
- Screen-reader testing on real assistive technology is still to do (see `TESTING.md` §7).
