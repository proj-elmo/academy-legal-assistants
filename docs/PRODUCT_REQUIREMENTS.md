# Product requirements

## Purpose

The Academy of Legal Assistants (ALA) educates, certifies and verifies legal assistants who support solicitors in England and Wales. It also gives law firms a trustworthy directory for finding and checking those professionals. The certification is a private professional credential. It is not a regulated qualification, and it does not authorise anyone to give legal advice or carry out reserved legal activities.

## Audiences

| Audience | Needs |
|---|---|
| Aspiring and working legal assistants, legal secretaries, paralegals, virtual assistants | Practical, credible training; a verifiable credential; visibility to employers |
| Law firms and solicitors hiring or engaging support | Confidence in a candidate's knowledge; quick verification; a safe way to make contact |
| Academy operators | A platform that runs itself, with clear metrics, controls and escalation |

## Customer states (independent attributes)

| Attribute | Source of truth | Effect |
|---|---|---|
| Registered (free) | `users` | Preview lessons; muted, "unverified" directory profile with name, experience and enquiry button |
| Enrolled | `enrolments.status = active` | Full programme access |
| Certified | `certificates.status = valid` | Credential ID, PDF certificate, public verification page, badge, QR code, LinkedIn sharing, enhanced profile |
| Active Verification subscription | `subscriptions` (active, trialing, or past due within the grace period) | Combined with valid verification: active badge, priority listing, revalidation date |
| Verification valid | `verifications.valid_until > now` | Renewed by annual revalidation |

The directory tier is `active` when the person is certified, has an active subscription and has a valid verification. It is `certified` when they hold a certificate but not all three. Otherwise it is `free`. The fields shown at each tier are configured in the admin settings.

## Pricing (configurable at `/admin/settings`)

- Free registration.
- ALA Certified Legal Assistant: one-off payment (default £149).
- ALA Active Verification: monthly (default £9.99) or annual (default £99). Available to certified holders only.
- Discount codes: percentage or fixed amount, with expiry and redemption limits.

## Functional requirements

1. **Learning.** 20 modules in six stages, at least 120 lessons and 40–60 hours of study. Lessons use rich blocks, diagrams, 10 interactive activity kinds and inline checks. The three foundation modules are sequential, then the remaining modules unlock. Learners can resume where they left off, use a distraction-free mode, and receive feedback instantly.
2. **Adaptive learning (deterministic).**
   - Competency mastery uses a recency-weighted, difficulty-weighted measure with a prior.
   - Flashcards and missed questions are scheduled with SM-2 spaced repetition.
   - Revision sessions target weak competencies at matched difficulty.
   - A daily challenge interleaves competencies.
3. **Gamification (restrained).**
   - XP that cannot be farmed, five professional levels, achievements, streaks with earned freezes, weekly goals and a pathway map.
   - A skill tree, an optional pseudonymous leaderboard, and celebrations that respect reduced-motion settings.
4. **Assessment.**
   - Module assessments: default 15 questions, 70% pass mark, a daily attempt limit, and a full review afterwards.
   - Final examination: default 100 questions stratified across modules, 150 minutes, 75% pass mark, 7-day cooldown, optional attempt cap, self-declared extra time, and a competency report.
   - Marking happens only on the server.
5. **Simulations.** At least 40 virtual-firm simulations across 6 fictional firms. Each has a workspace (inbox, calendar, tasks, matters, documents, files, contacts, billing, chat), 11 task kinds, seeded variation, rubric feedback, model answers and a debrief. Six certification simulations are required before the final exam.
6. **Certification.**
   - A credential ID (`ALA-YYYY-XXXX-XXXX`), a PDF certificate and a public verification page.
   - SVG badges, a QR code, a LinkedIn add-to-profile link, and revocation by an administrator.
7. **Active Verification and revalidation.** Annual cycle:
   - The invitation goes out when the configurable window opens, with a reminder and an expiry notice.
   - Revalidation means confirming the profile, reaffirming the code of conduct, and passing a 30-question reassessment.
   - The verification history is public.
8. **Directory.**
   - Search, filters (tier, practice area, software, availability, location) and pagination.
   - Entitlement-filtered fields, consent to be listed, and profile photos.
   - Enquiries are routed through the platform with spam protection; contact details are never published.
9. **Commerce.** Stripe Checkout and Billing, signature-verified idempotent webhooks, refunds, the billing portal, reconciliation and a test mode. A mock provider is used for development.
10. **Communications.**
    - 20 branded transactional templates, admin overrides, one-click unsubscribe from marketing and reminders, and a daily cap.
    - Templates cover: magic link, welcome, enrolment, course start, learning reminder, course complete, assessment result, certification, membership, renewal reminder, payment failed, revalidation invite, revalidation complete, verification expired, enquiry received, enquiry confirmation, enquiry reply, subscription cancelled, admin alert and support received.
11. **Administration.** KPIs, funnel, MRR, churn and LTV, plus users, payments, refunds, discounts, settings, entitlements, content inventory and question performance, overrides, enquiries, support, certificates, email templates, analytics, system health, alerts, audit log and CSV exports.
12. **Public site.** Homepage, About, Qualification, Curriculum, Learning experience (interactive previews), Assessment and certification, Directory, Profiles, Membership, Verification, Pricing, FAQ, Contact, Register, Sign in, Terms, Privacy, Cookies, Refunds, Code of conduct.

## Non-functional requirements

- **Zero runtime AI**, and near-zero marginal cost per learner.
- **Security:**
  - passwordless sign-in;
  - hashed tokens and sessions;
  - CSP, rate limits, optional Turnstile and honeypots;
  - RBAC and an audit log;
  - secure cookies;
  - answers never exposed.
- **Privacy (UK GDPR):**
  - first-party analytics only, cookieless unless the user consents;
  - consent records;
  - data export and deletion;
  - set retention periods.
- **Accessibility:** WCAG 2.2 AA intent, full keyboard operation, no drag-only interactions, visible focus, reduced-motion support, semantic structure, text alternatives for diagrams.
- **Performance:**
  - server-rendered HTML and fonts served from the site;
  - small client scripts, loaded only on interactive pages;
  - no third-party scripts except optional Turnstile and Stripe-hosted checkout.
- **SEO:**
  - unique metadata and canonical URLs;
  - JSON-LD (organisation, course and offers, FAQ, credential);
  - a sitemap;
  - private and paid content set to noindex and excluded from robots.
- **Operability:** daily cron, alerts emailed to admins, backups, and spending guards.

## Content integrity rules

- Do not invent statistics, testimonials, partnerships, accreditation, founding dates or staff.
- Do not claim that the content has had independent human expert review. Automated or AI-assisted quality checks must not be presented as expert review. Accuracy caveats are recorded in `docs/CONTENT_REVIEW_NOTES.md` for a qualified human to review before launch.
- Do not invent legal procedures or deadlines. Where rules change (for example, employment tribunal time limits under the Employment Rights Act 2025), content gives the current position with a date and tells learners that the fee earner confirms dates.
- Learners are taught to support solicitors, not to give legal advice.
