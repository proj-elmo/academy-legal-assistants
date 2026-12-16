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

- Checks every module, lesson, question, flashcard, activity, diagram, simulation, revalidation item and resource against `docs/CONTENT_SCHEMA.md` and `docs/SIMULATION_SCHEMA.md`.
- Also checks: unique ids; that answer keys reference real options; competency and module cross-references; and the brief's minimums (modules, lessons, questions, simulations, diagrams, resources, achievements, hours).
- Scope it with `node scripts/validate-content.mjs m05`, `sims`, `reval` or `resources`. `--strict` treats warnings as errors.
- Current result: no errors.

## 2. Typecheck

`tsconfig.json` covers the Worker and server code with Cloudflare types. `tsconfig.client.json` covers browser scripts (`src/scripts`) and the shared scoring engine with DOM types. Both report 0 errors.

## 3. Unit tests (vitest) — `tests/unit`, 414 tests

| File | Covers |
|---|---|
| `scoring.test.ts` | Deterministic marking for every question kind: single/multi choice, true/false, ordering, matching, cloze, numeric, email-compose rubric. Partial credit and pass thresholds. |
| `srs-time-crypto.test.ts` | SM-2 scheduling (`srsNext`), London-day boundaries for streaks and daily items, token generation, hashing. |
| `content.test.ts` | Registry integrity. **All 179 lesson activities and 188 simulation tasks are proven solvable**: the stored answer scores full marks through the same engine the server uses. |

`cloudflare:workers` is stubbed (`tests/stubs/cloudflare-workers.ts`) so server modules import in Node.

## 4. End-to-end (Playwright) — `tests/e2e`, 41 tests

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

Notes:

- Every journey sends a random `cf-connecting-ip` (`distinctIp`) so per-IP rate limits behave as in production.
- The admin session is cached in `.playwright-auth/` (gitignored) because the per-address sign-in limit is 5 per hour. If you rerun the suite many times within an hour on a fresh database, you can clear the local `rate_limits` table in `.cloudflare/state/v3/d1/...sqlite`.
- `/api/dev/answer-key`, `/api/dev/unlock`, `/api/dev/enrol` and `/api/dev/certify` are test aids. They return 404 in production and when real email is configured, and the middleware also blocks them in production.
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
