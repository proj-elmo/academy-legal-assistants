# Master plan

## Goal

Launch the Academy of Legal Assistants as a complete commercial platform that runs itself. It covers education, certification, Active Verification membership and a professional directory, at near-zero marginal cost per learner and with zero runtime AI.

## Delivery approach

The work was organised as parallel workstreams, each with its own folders and contracts, so they could proceed without blocking each other:

| Workstream | Output | Contract |
|---|---|---|
| Platform core | DB schema and migrator, auth, sessions, settings, security, email, analytics, payments, cron | `src/lib/server/*`, `migrations/` |
| Engines | Deterministic scoring, SRS, mastery, path locking, assessment drawing and marking, simulation materialisation | `src/lib/engine/*`, `learning.ts`, `assessment.ts`, `simulation.ts` |
| Content (20 modules) | Lessons, questions, flashcards, daily items, diagrams, activities | `docs/CONTENT_SCHEMA.md` and the validator |
| Simulations (6 firms) | Firm files and 42 simulations, 6 of them for certification | `docs/SIMULATION_SCHEMA.md` and the validator |
| CPD and resources | 60 CPD units (773 questions), 41 resources | Validator |
| Free lesson | "Your First Day at a Law Firm" | Unit and e2e tests |
| Public site | Marketing, legal and informational pages | `Base.astro` and the design system |
| Learner app | Pathway, lesson player and interactive runtime, dashboard, engagement features | `App.astro` and the APIs |
| Assessment and simulation UI | Paper runner, exam, results, simulation workspace | Server engines |
| Professional and commerce | Directory, profiles, enquiries, certificates, verification, checkout, instalments, membership, CPD, funnel | Server engines |
| Operations | Admin dashboard, exports, health | Admin APIs |
| Quality | Validator, unit and content-integrity tests, Playwright journeys, screenshots | `docs/TESTING.md` |

## Phases

1. **Foundation:** scaffold, schema, core libraries, brand and design system, content contracts. ✅
2. **Content production:** 20 modules, 42 simulations, revalidation bank and resources, written in parallel and validated. ✅
3. **Product surfaces:** public site, learner app, assessments, simulations, professional features, admin. ✅
4. **Hardening:** end-to-end journeys, screenshot review, accessibility and performance passes, security review. ✅
5. **Pre-launch, needs human input:** see below.
6. **Launch:** follow DEPLOYMENT.md, then the operations rhythm in OPERATIONS.md.

## Pre-launch decisions and inputs for the founder

1. **Legal entity details** for the Terms, Privacy and Refund pages: company name, number and registered address. Placeholders are marked `[to be confirmed]`.
2. **Qualified human review of content.** All content was drafted and checked automatically, then cross-checked against official sources where noted. It has **not** been reviewed by an independent legal professional. Work through `docs/CONTENT_REVIEW_NOTES.md` first, especially time limits, form numbers and the 2025–2026 legislative changes.
3. **Approve infrastructure and payment accounts:** the Cloudflare plan, the Resend domain, Stripe test mode and then live mode.
4. **Set `ADMIN_EMAILS`** to real operator addresses.
5. **Choose the pricing and policy defaults** you want at launch (all editable in the admin): pass marks, exam length, cooldown and retake policy, CPD units required and pass mark, and directory entitlements.
6. **Trade mark and name checks** for "Academy of Legal Assistants" and the emblem.

## Success measures (from first-party analytics)

- Visitor → registration → enrolment conversion.
- Lesson 1 started within 24 hours of enrolment.
- Module 1 assessment pass rate.
- Exam pass rate and the competency gaps it reveals.
- Certification → Active Verification uptake, monthly churn and CPD completion; free lesson to purchase conversion and instalment take-up.
- Directory enquiries per certified and active profile.
