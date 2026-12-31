# Feature matrix and competitive learning

This note compares the learning mechanics of well-known platforms, as they publicly describe them, with what ALA builds. It looks at mechanics only: nothing here copies another product's content, branding, characters or visual design. Competitor features change often, so treat these as design patterns rather than current product facts.

## Patterns adopted

| Pattern | Seen in | What ALA does with it | Where |
|---|---|---|---|
| Learn by doing: short explanation, then an interactive problem | Brilliant, Codecademy | Each lesson mixes text blocks with inline checks and 10 kinds of activity (match, sequence, prioritise, classify, spot the error, compare, fill the blank, branching, email composition, decision tree) | Lesson player |
| Streaks with forgiveness, daily habit, XP and levels | Duolingo | A streak with earned freezes (one per 7-day run, up to 2), a daily challenge, XP for each source once only (no farming), five professional levels | `learning.ts`, dashboard |
| Leagues and leaderboards | Duolingo | Optional, pseudonymous, weekly or all-time. Off by default, because a professional audience may not want public ranking | `/leaderboard` |
| Skill tracks and progress maps | DataCamp, Codecademy | A pathway map across six stages; module locks explained | `/learn` |
| Assessments to find gaps, then targeted practice | DataCamp | A competency mastery map, with revision sessions aimed at weak competencies | `/skills`, `/revision` |
| Virtual work experience with realistic artefacts | Forage | 42 simulations in 6 fictional firms with a desktop-like workspace: inbox, calendar, tasks, matters, documents, files, contacts, billing, chat | `/simulations` |
| Hands-on rooms, badges for completion | TryHackMe | Simulations as the practical rooms, achievements for milestones, and certification simulations as a capstone | Achievements |
| Branching scenarios and decision trees | Articulate Storyline (authoring pattern) | Branching activities and simulation tasks, scored against the best path with partial credit | `scoring.ts` |
| Case briefs, flashcards, practice MCQs for legal study | Quimbee | Key terms and flashcards for each module (521), practice pools, explanations with sources | `/flashcards` |
| Spaced repetition flashcards | Quizlet, Anki-style | SM-2 scheduling with Again/Hard/Good/Easy grades and keyboard shortcuts | `srs.ts` |
| Verifiable digital credentials, shareable badges | Credly | A credential ID, a public verification page, SVG badges reflecting live status, a QR code, a LinkedIn add-to-profile link, a schema.org credential | `/verify/<id>`, `/badge/<id>.svg` |

## Deliberate differences

| Common pattern | ALA choice | Reason |
|---|---|---|
| AI tutors and chatbots | **None** | The brief requires zero runtime AI. Every explanation is pre-authored and the same for every learner, which keeps marginal cost close to zero |
| Hearts and lives that block learning | Not used | Professional learners should never be locked out for mistakes. Limits apply only to graded attempts (daily attempt limit, exam cooldown) |
| Loud celebrations and mascots | Restrained progress-ring or seal animation, off with reduced motion | Keeps an institutional tone |
| Credential-only platforms (badge without training) | Training, assessment, credential and directory together | The verification page shows exactly what was assessed |
| Paid LMS or SCORM stack | Custom, content as code on Workers and D1 | No licence fees per learner, and full control |

## ALA feature checklist (brief → implementation)

| Requirement | Status |
|---|---|
| Free directory profile, muted and unverified | ✅ `profiles.tier = free`, `.prof-free` |
| £149 certification, credential ID, PDF, verify page, badge, QR, LinkedIn, enhanced profile | ✅ |
| £9.99/£99 membership, active badge, annual CPD (4 units a period), period history | ✅ |
| Free lesson "Your First Day at a Law Firm" with claim on registration | ✅ |
| ALA Certification / ALA Complete (upfront or 3 instalments, 12 months included) | ✅ |
| Acquisition funnel analytics, consented follow-ups, abandoned-checkout recovery | ✅ |
| 60-unit CPD library, CPD dashboard and record | ✅ |
| Independent attributes, configurable pricing | ✅ `getMemberStatus`, `/admin/settings` |
| 20 modules, at least 120 lessons, at least 1,000 questions, at least 40 simulations, at least 50 diagrams, at least 30 resources, at least 30 achievements, 40–60 hours | ✅ see CONTENT_INVENTORY.md |
| Final exam of about 100 questions with configurable pass mark, time, accommodations, report and retake | ✅ |
| Virtual law firm engine, 6 firms, deterministic, procedural variation | ✅ |
| Gamification set (XP, levels, achievements, streaks, weekly goals, pathway, daily, skill tree, leaderboard, mastery) | ✅ |
| Adaptive learning (mastery, SRS, revision, difficulty matching) | ✅ |
| Server-side marking, answers never exposed | ✅ |
| Directory search and filters, entitlements, consent, enquiry routing, spam protection | ✅ |
| Automated CPD periods, reminders, lapse and reinstatement | ✅ cron |
| Distraction-free mode and resume | ✅ |
| Rate limiting, bot protection, RBAC, audit, secure cookies | ✅ |
| Stripe test mode, webhooks, idempotency, refunds, discounts, portal, reconciliation | ✅ |
| Admin dashboard with analytics and exports | ✅ |
| First-party analytics, consent, spending protection, backups | ✅ |
| SEO, accessibility, performance | ✅ see TESTING.md |
| 14+ email templates and unsubscribe | ✅ 20 templates |
| Affiliate programme (apply, attribution, ledger, dashboard, resources, payouts) | ✅ see AFFILIATES.md |
| Institutional partnerships (org accounts, co-branded pages, group licences, reporting) | ✅ |

## ALA Insights (brief → implementation)

| Brief area | Implementation | Status |
|---|---|---|
| Flat URLs, homepage, layouts, discovery, library | `src/pages/insights/*`, `src/components/insights/*` | Built, e2e 13 |
| Taxonomy, formats, series, authors | migration 0005, admin taxonomy/authors | Built, e2e 14 |
| Search, filters, sorting, pagination, canonical/noindex | `listPublished`, `/api/insights/search` | Built, e2e 13 |
| Article templates, TOC, progress, takeaways, sources, related, CTAs, sharing | `[slug].astro`, `insights-related.ts` | Built, e2e 13 |
| Interactive embeds (server-scored) | `engine/exercise.ts`, `/api/insights/exercise` | Built; drag-and-drop uses accessible move buttons |
| Semantic SEO registry, clusters, cornerstones, intent ownership | `seo-registry.ts`, `architecture.json`, admin SEO | Built, e2e 15 |
| Cannibalisation prevention | `seo-overlap.ts`, conflicts dashboard | Built; "potential" conflicts, decisions by editors |
| Link graph, audit, recommendations, bidirectional workflow | `seo-links.ts`, `seo-audit.ts`, amendments queue | Built; amendments need approval by default |
| Content library | 40 drafts, status fact-check | Written; not published |
| Technical SEO (meta, JSON-LD, RSS, sitemap, redirects) | article page, feeds | Built; Search Console verification is manual; Search Console data warehoused hourly (`/admin/search`) |
| ALA Briefing newsletter | `newsletter-public.ts`, `newsletter.ts` | Built; volume capped to the free email tier |
| Research reports and surveys | `research.ts` | Built; unpublished until real data exists |
| Partner integration | affiliate destinations, partner reading lists, sponsored disclosure | Built |
| Editorial CMS, calendar, roles, audit | `src/pages/admin/insights/*` | Built; non-admin roles recorded, not enforced yet |
| SEO dashboards, CSV, APIs | `admin/insights/seo/*`, `/api/insights/v1/*` | Built |
| Agent API and CLI with scoped tokens | `agent-auth.ts`, `insights-cli.mjs` | Built; agent publishing disabled by default |
| Pre-publication checks with exceptions | `insights-checks.ts` | Built (18 checks) |
| Editorial analytics and attribution | `insights-analytics.ts` | Built; no real traffic data yet |
| Lifecycle and maintenance | cron + `insights-cli analyse` | Built; full analysis runs offline on the free plan |
