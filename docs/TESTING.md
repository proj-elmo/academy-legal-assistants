# Testing

Every layer has an automated check. Run them in this order before any deploy:

```bash
npm run validate:content     # content structure, cross-references, targets
npm run typecheck            # server (workers types) and client (DOM) TypeScript
npm test                     # vitest unit tests
npm run build                # production build
npm run test:e2e             # Playwright journeys against the dev server
```

## 1. Content validator — `scripts/validate-content.mjs`

- Checks every module, lesson, question, flashcard, activity, diagram, simulation, CPD unit, resource and the free lesson against `docs/CONTENT_SCHEMA.md` and `docs/SIMULATION_SCHEMA.md`.
- Also checks: unique ids; that answer keys reference real options; competency and module cross-references; and the brief's minimums (modules, lessons, questions, simulations, diagrams, resources, achievements, hours).
- Scope it with `node scripts/validate-content.mjs m05`, `sims`, `reval`, `resources`, `cpd` or one unit such as `cpd-007`. `--strict` treats warnings as errors.
- Current result: no errors.

## 2. Typecheck

`tsconfig.json` covers the Worker and server code with Cloudflare types. `tsconfig.client.json` covers browser scripts (`src/scripts`) and the shared scoring engine with DOM types. Both report 0 errors.

## 3. Unit tests (vitest) — `tests/unit`, 533 tests

| File | Covers |
|---|---|
| `scoring.test.ts` | Deterministic marking for every question kind: single/multi choice, true/false, ordering, matching, cloze, numeric, email-compose rubric. Partial credit and pass thresholds. |
| `srs-time-crypto.test.ts` | SM-2 scheduling (`srsNext`), London-day boundaries for streaks and daily items, token generation, hashing. |
| `commerce.test.ts` | Instalment schedules (£179 in three: £59.68, £59.66, £59.66), enrolment quotes for both products (settings-driven, discounts before splitting), and Stripe Checkout parameters for upfront and instalment purchases. |
| `cpd-period.test.ts` | Period arithmetic, counting (each unit counts once, in the period of its first pass), period-end decisions, the 3-day grace, reminders, reinstatement and the state summary. |
| `free-lesson.test.ts` | Free-lesson marking and competency report; the public lesson payload carries no answers, explanations or feedback. |
| `commission.test.ts` | Commission rules: VAT-exclusive net, tiers and caps, instalments, proportional refund reversal, attribution choice and windows, payout eligibility and dates, application risk, prohibited-claim detection, referral destinations. |
| `resources.test.ts` | Seeded affiliate marketing copy passes the prohibited-claim check, carries disclosure wording and takes prices from settings. |
| `certificate-pdf.test.ts` | The certificate PDF embeds Gill Sans Nova (Book and SemiBold) with a ToUnicode map, without fontkit. |
| `content.test.ts` | Registry integrity. **All 179 lesson activities and 188 simulation tasks are proven solvable**: the stored answer scores full marks through the same engine the server uses. |

`cloudflare:workers` is stubbed (`tests/stubs/cloudflare-workers.ts`) so server modules import in Node.

## 4. End-to-end (Playwright) — `tests/e2e`, 103 tests

Insights specs: `13-insights-public` (homepage, library, article templates, preview, redirects, exercises, feeds, newsletter), `14-insights-admin` (editor, checks and exceptions, slug redirects, taxonomy, images, agent tokens, newsletter digest, research), `15-insights-seo` (agent API, import, overlap, amendments, partner reading list, dashboards, CSV). Dev-only seed endpoints: `/api/dev/insights-seed`, `/api/dev/agent-token`.


The suite runs against `astro dev` with local D1/R2 (miniflare), `PAYMENTS_MODE=mock` and log-only email. Magic links are read from the dev outbox through `/api/dev/last-link`.

- **`01-public-auth`**
  - Every public page returns 200 with an h1, title and meta description, and no page errors.
  - Security headers, the 404 page, private-route redirects and the consent banner.
  - Registration and sign-in by magic link; single-use links.
  - Sign-in that does not reveal whether an account exists.
  - Honeypot and consent requirements; refusal of cross-origin POSTs.
- **`02-certification-journey`** (serial, one learner)
  - The free directory profile shows as muted and Unverified.
  - Mock checkout enrols the learner, and a lesson renders.
  - A module assessment is answered through the UI; the page never contains answers.
  - The final exam leads to a certificate PDF, a public verify page and a badge; the PDF is private to the owner.
  - A monthly subscription makes the badge read ACTIVE VERIFICATION.
  - An enquiry from another account reaches the learner without exposing emails, and gets an inbox reply.
  - Admin views.
- **`03-practice-sim-admin`**
  - Simulation: briefing, workspace, submit, then debrief with a score.
  - Revision marking, a flashcard flip and grade, and one daily-challenge answer.
  - Admin changes the certification price, `/pricing` reflects it, and the price is reset.
  - Admin refunds a mock purchase, and it shows as refunded.

- **`04-free-lesson`**: an anonymous visitor completes the whole first-day lesson, the page never contains answer keys, then registers and the attempt is claimed into the account with XP.
- **`05-commerce-funnel`**: pricing shows both products; pricing reflects settings with the recommended package and instalment toggle; Certification upfront and Complete by instalments through mock checkout; a failed instalment blocks the exam; certifying starts the included membership; refunds cover every instalment paid; the acquisition funnel in Admin → Analytics.
- **`06-cpd`**: the CPD dashboard, a unit and its assessment, a unit page that never contains the assessment bank, a pass recorded as 1 of 4, period renewal, a repeat pass that does not count, lapse back to the earned qualification, reinstatement, and a locked library without membership.
- **`07-affiliate-apply`**: the affiliate page shows rates and prices from settings, the calculator responds to the keyboard, the draft terms and guidelines render, and an applicant applies, verifies by email and lands on an active account. Cross-origin and invalid applications are refused.
- **`08-partnerships`**: every section of `/partnerships` renders; the platform figures match counts computed from `content/`; the page contains no answer key; the embedded exercise is marked by the server and updates the competency indicator; the showcase tabs work by keyboard; an enquiry is stored and both emails are sent.
- **`09-affiliate-dashboard`**: every affiliate page and the account states (none, pending, suspended); link creation, archiving and QR codes; code requests; performance ranges; the ledger and statement CSV; resources and generated graphics; the payout reference refuses full account numbers; admin read-only view.
- **`10-partner-org`**: co-branded pages (published, preview, unbranded, 404), referral visits from them, team invitations and roles, access-code redemption granting an enrolment, aggregate progress with per-learner rows only by consent, and isolation between organisations and roles.
- **`11-partners-admin`**: overview; approving an affiliate; issuing a code; creating an organisation and its terms; publishing a page; the payout batch from preparation to paid; the reports API with an admin session or bearer token, refusing anonymous requests.
- **`12-referral-journey`**: the full flow on real routes:
  1. An affiliate applies, verifies and is approved automatically.
  2. The affiliate creates a campaign link and adds a payout reference.
  3. A consenting visitor follows the link, starts the free lesson, registers and buys ALA Complete in instalments.
  4. Each collected instalment accrues commission; a failed one does not.
  5. A partial refund reverses a proportional amount.
  6. A visitor who declines cookies is still attributed by registering through the referral URL.
  7. The dashboard and statement show no learner identity.
  8. After the holding period an administrator approves, batches, exports and pays.
  9. Learners and the affiliate cannot reach each other's data or the admin area.

Notes:

- Every journey sends a random `cf-connecting-ip` (`distinctIp`) so per-IP rate limits behave as in production.
- The admin session is cached in `.playwright-auth/` (gitignored) because the per-address sign-in limit is 5 per hour. If you rerun the suite many times within an hour on a fresh database, you can clear the local `rate_limits` table in `.cloudflare/state/v3/d1/...sqlite`.
- `/api/dev/answer-key`, `/api/dev/unlock`, `/api/dev/enrol`, `/api/dev/certify`, `/api/dev/affiliate`, `/api/dev/partner-org`, `/api/dev/partners-seed` and `/api/dev/journey` are test aids. They return 404 in production and when real email is configured, and the middleware also blocks them in production.
- Use another port with `E2E_PORT=4400 npm run test:e2e`. The config starts its own server with `--ignore-lock` if none is running.

## 5. Link crawl — `scripts/check-links.mjs`

Crawls every internal link from `/` with the dev server running. `node scripts/check-links.mjs admin` crawls as an admin.

- As a fully unlocked, certified learner: 440 pages; the only 404 is `/admin`, which is expected.
- As an admin: 156 pages, 0 broken.

## 6. Responsive and visual checks

- Key public and learner pages were screenshot at 390, 768 and 1440 px and checked for horizontal overflow (`scrollWidth > innerWidth`).
- Current result: no overflow.
- Long button labels wrap below 640 px.

## 7. Manual checks before launch

- Screen-reader pass (VoiceOver/NVDA) on: lesson activities, the simulation workspace and the exam timer.
- Real Stripe test-mode checkout, plus the webhook through `stripe listen`. The mock path skips signature verification.
- Resend delivery and the List-Unsubscribe header in Gmail and Outlook.
- `npx cf deploy --dry-run`, to confirm the bundle size against your Workers plan.
