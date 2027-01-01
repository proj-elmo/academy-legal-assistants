# Academy of Legal Assistants — working notes for Claude

Commercial education, certification and directory platform for legal assistants (England & Wales).
Astro 7 SSR on Cloudflare Workers, D1, R2, Stripe (REST). Email: Cloudflare Email Service for all transactional email; Resend for marketing only: ALA Briefing editions and the automated email flows (Cloudflare does not allow marketing email). **Zero runtime AI.**

## Copy and editorial voice (read first)
Before writing or editing ANY public-facing copy (pages, components, emails, notifications, metadata, microcopy, course/CPD/simulation content, Insights articles), read `BRAND_VOICE.md` and follow it. Run `npm run lint:copy -- <paths>` on what you changed and resolve or justify every flag. This applies to every development and content-production agent.

## Marketing emails (ALA Briefing)
When an email is agreed in conversation, save it as `content/email/<yyyy-mm-topic>.md` (format in `content/email/README.md`), commit and deploy. It then appears in Admin → Email marketing → Campaigns → Prepared drafts, where the admin creates the draft with one click, tests and sends it. Never create or send campaigns by writing to the production database.
Automated flows (e.g. registered-but-not-enrolled) live in `content/email/flows/<flow>/NN-topic.md` (format in `content/email/flows/README.md`); steps agreed in conversation are saved there, committed and deployed, and the admin edits (wording and day), adds, previews, tests and switches them on or off in Admin → Email marketing → Flows; admin edits are stored in the database and override the files. Marketing consent only; never type prices (use the {{placeholders}}).

## Social media assets
Admin → Social media → Asset generator (`/admin/social`) builds posts for LinkedIn, Instagram, Facebook, X, TikTok, YouTube Shorts, Threads and Pinterest as static images, carousels (ZIP of PNGs, PDF for LinkedIn documents), stories and short silent platform videos (recorded in the browser). Copy lives in `content/social/library.json` (angles by content type, {{placeholders}} as for flows); awareness posts use real lesson summaries and blog posts use published Insights articles. Renderer: `src/scripts/social-render.ts`; generator: `src/lib/server/social.ts`; product screenshots: `public/social/screens` (fictional first name only). Platform walkthrough videos (cursor clicks through the real platform, camera zooms, captions) are defined in `content/social/walkthroughs.json` and (steps marked "short" make the sped-up short clip, the default for TikTok, YouTube Shorts and Instagram) and recorded by `node scripts/capture-walkthroughs.mjs` (dev server running; `BASE=` to change the port) into `public/social/walkthroughs` and `content/social/walkthrough-captures.json`: re-run it after changing a walkthrough or the screens it shows. Same claims rules as all copy; nothing is posted automatically.

## Search Console warehouse
Admin → Search Console (`/admin/search`) shows Google Search data kept in D1 (`gsc_*` tables) beyond Search Console's 16 months: an hourly job (`src/lib/server/search-console.ts`) fetches final days through Connect with Google (OAuth secrets `GSC_OAUTH_CLIENT_ID`/`GSC_OAUTH_CLIENT_SECRET`, encrypted refresh token in `gsc_auth`) or a service account (`GSC_SERVICE_ACCOUNT_JSON`), read-only scope, and archives each complete month to R2 (`gsc/YYYY-MM.json.gz`). Never delete warehouse rows. Details: `docs/INSIGHTS.md` §8.

## Commands
- `npm run dev` — dev server on :4321 (local D1/R2 via miniflare; migrations apply automatically on first query)
- `npm run build` — production build (output under `.cloudflare/`)
- `npm run validate:content` — content validator (`node scripts/validate-content.mjs [m05|sims|reval|resources] [--strict]`)
- `npm run lint:copy` — editorial copy linter (`scripts/lint-copy.mjs`, rules in `src/lib/engine/copy-lint.ts`; flags, never rewrites)
- `npm test` — vitest unit tests; `npm run test:e2e` — Playwright journeys
- Dev sign-in without email: POST `/register` or `/login`, then GET `/api/dev/last-link?to=<email>` and POST the token to `/auth/verify`. `/dev/outbox` lists logged emails. Both 404 in production.
- Mock payments (dev): `PAYMENTS_MODE=mock` → checkout redirects to `/checkout/test`.

## Layout
- `content/` — all course content (JSON/Markdown). Schemas: `docs/CONTENT_SCHEMA.md`, `docs/SIMULATION_SCHEMA.md`. Accuracy caveats: `docs/CONTENT_REVIEW_NOTES.md`.
- `src/lib/content` — content registry (`MODULES`, `getLesson`, `moduleQuestions`, `simulations`, ...).
- `src/lib/engine/scoring.ts` — deterministic scoring shared by client and server.
- `src/lib/server/*` — server-only: db, auth, payments, learning (XP/streaks/mastery/SRS/path), assessment, simulation, certification, directory, email, settings, security, analytics, status.
- `src/lib/web/http.ts` — `json`, `bad`, `readBody`, `apiUser`, `apiAdmin`, `pageUser`, `pageAdmin`, `flash`.
- `src/layouts/Base.astro` (public), `App.astro` (learner shell), `Admin.astro` (operations).
- `src/styles/global.css` design tokens and primitives; `app.css` learner shell. Area-specific CSS goes in its own file under `src/styles/` or in component `<style>`.
- `src/middleware.ts` — session, consent, security headers, pageview analytics.
- `src/worker.ts` — Worker entry with `scheduled` cron.

## Rules
- Never send correct answers for exam/assessment/revalidation questions to the client. Score server-side.
- Never publish a member's email or phone. Enquiries route through the platform.
- No invented statistics, testimonials, partners, accreditation, founding dates or staff. The only approved team-background statement is the one in BRAND_VOICE.md §11.
- No site-builder credit in the footer (removed by the founder, 28 December 2026). Do not add one.
- Certification is a private credential: never describe it as regulated or as conferring solicitor status.
- All prices/thresholds come from `getSettings()`; never hard-code £ amounts in pages.
- State-changing API routes: use `apiUser`/`apiAdmin` (they enforce same-origin) and rate-limit public endpoints.
- Brand: deep green `#14261F`, ivory `#F7F3EA`, restrained gold `#9A7A2E`; Gill Sans Nova is the only typeface, everywhere (headings too; no italics; licensed webfont in public/fonts — do not redistribute; PDF/SVG subsets via scripts/build-brand-fonts.py). No gavels, scales, purple/blue SaaS gradients.
- Accessibility: keyboard operable, visible focus, labels, `prefers-reduced-motion` respected.
