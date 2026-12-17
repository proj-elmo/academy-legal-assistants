# Design system

The aim is an institution, not a start-up. It should feel calm, exact and trustworthy, closer to a professional body's register or a well-set legal document than a SaaS dashboard. There are no gavels, scales of justice, purple-to-blue gradients or rows of generic icon cards.

## Brand

- **Name:** Academy of Legal Assistants (ALA). The flagship credential is the *ALA Certified Legal Assistant*, and the membership is *ALA Active Verification*.
- **Emblem:** two concentric arches standing on a ledger line, with a gold rule and a keystone dot, set in a ringed roundel. The arch is the threshold of the profession. The ledger line stands for record, accuracy and administration. The files are `public/brand/emblem.svg`, `src/components/Emblem.astro`, `public/favicon.svg`, `logo.svg` (lock-up) and `wordmark.svg`.
- **Seal and badges:** a ticked roundel with circular lettering, the arch emblem and the credential name. Certified uses an ivory field with a green ring. Active uses a green field with a gold ring. The same generator (`badgeSvg` in `src/lib/server/certification.ts`) produces the static files (`public/brand/badge-*.svg`, `seal.svg`, from `scripts/build-badges.mjs`) and the live per-credential badges at `/badge/<id>.svg`.
- **Certificate:** A4 landscape. It has a double rule border with gold corner ornaments, a serif hierarchy, the holder's name in large italic, the credential ID, issue date, a QR code to the verification page, the emblem, and the statement that it is not a regulated qualification.

## Colour tokens (`src/styles/global.css`)

| Token | Hex | Use |
|---|---|---|
| `--green-900` | `#14261F` | Primary ink for headings, primary buttons and dark sections |
| `--green-950` | `#0E1B16` | Footer |
| `--green-700` / `--green-600` | `#2A4A3D` / `#3C6152` | Hover, progress, secondary emphasis |
| `--green-100` | `#E3EBE6` | Tags, quiet fills |
| `--ivory` | `#F7F3EA` | Page background |
| `--paper` | `#FBF9F4` | App background, table headers |
| `--gold-500` / `--gold-600` / `--gold-ink` | `#B5933F` / `#9A7A2E` / `#775C1E` | Rules, active badge, accents; `--gold-ink` for gold text (AA on ivory) |
| `--ink` / `--ink-2` / `--muted` | `#1C2321` / `#3A4340` / `#5A6360` | Text |
| `--rule` / `--rule-strong` | `#E2DCCD` / `#CBC2AD` | Hairlines and borders |
| `--ok`, `--bad`, `--warn` (+ `-bg`) | | Feedback states, always paired with text and icons, never colour alone |

Gold is used sparingly: rules, eyebrows, the active badge and one highlight per view.

## Typography

- **One typeface: Gill Sans Nova**, everywhere: Book (400), SemiBold (600), Bold (700). Nothing else is used for headings, body, UI, figures, emails, badges, the certificate PDF or the social image.
- Headings use Book at weight 400 with tight leading. The `--serif` and `--mono` tokens still exist by name but both resolve to Gill Sans Nova; figures use `font-variant-numeric: tabular-nums`.
- There is no italic in the supplied family, so nothing is slanted: `font-synthesis: none`, and `em` is upright SemiBold (in headings, upright and gold).
- Body text is 18px (Gill Sans has a small x-height) with 1.6 line height. The WOFF2 files are in `public/fonts/` and declared with `@font-face` in `global.css`; Book and SemiBold are preloaded.
- **Embedded copies.** `scripts/build-brand-fonts.py` writes `src/lib/server/brand-fonts.ts`: Latin subsets as TrueType for the certificate PDF (pdf-lib cannot read WOFF2), and tiny WOFF2 subsets embedded in the badge, logo and wordmark SVGs, which are often shown as images that cannot fetch webfonts. Names with characters outside the PDF subset fall back to the base letter (Nguyễn → Nguyen). The font files permit embedding (OS/2 fsType 0).
- Emails list Gill Sans Nova first. Email clients do not load webfonts, so recipients without Gill Sans installed see the Helvetica/Arial fallback.
- Gill Sans Nova is a commercial Monotype typeface: keep the web licence current (it must cover web, PDF and SVG embedding) and do not redistribute the files.
- Scale: `h1` clamp(2.2–3.6rem), the hero up to 4.6rem, `h2` clamp(1.65–2.4rem), `h3` 1.4rem. Text measure is 68ch.
- Eyebrows are 0.75rem uppercase with 0.18em tracking in gold ink, preceded by a short gold rule.

## Layout and components

- **Containers:** `.wrap` (1180px), `.wrap-narrow` (820px), `.section` and `.section-tight`.
- **Editorial patterns, preferred over card grids:**
  - `.ledger`: numbered rows with hairlines, like a register;
  - `.split`: text beside an illustration;
  - `.stat`: a figure under a heavy top rule, used only for real figures;
  - `.panel`: a quiet bordered surface.
- **Buttons:**
  - `.btn` (green), `.btn-gold` (one per view at most), `.btn-outline`, `.btn-ghost`, `.btn-sm`, `.btn-lg`;
  - minimum height 2.9rem (2.2rem for small);
  - corner radius 3px.
- **Forms:** visible labels, hints, 1px borders with a gold focus ring (`--focus`), honeypot class `.hp`, and `.form-card`.
- **Notices:** `.notice` plus `-ok`, `-bad` or `-warn`, with a left rule.
- **Tags:** `.tag`, `.tag-gold`, `.tag-muted`, `.tag-ok`, `.tag-bad`, `.tag-outline`.
- **Directory profiles:**
  - `.prof-free`: dashed border, greyed avatar, muted text and an "Unverified" label;
  - `.prof` (certified): solid border;
  - `.prof-active`: gold top rule and border.
- **Learner shell:** a dark green sidebar with a gold inset marker for the current page, a sticky top bar, and focus mode (`body.is-focus`), which hides navigation and narrows the measure.

## Illustration

Original inline SVG only. The motifs are architectural arches, ledger lines, document stacks, folded letters, calendar grids, route and pathway lines, and fine guilloche dot textures (`.guilloche`). Illustrations use a thin stroke (1.25–2px), the green and gold palette, and no people's faces. Diagrams in lessons are drawn from data by components, so each has a text alternative.

## Motion

Motion is limited to 150–600ms transitions with an `ease` of `cubic-bezier(.2,.7,.2,1)`. Celebrations are restrained: a short draw-on of the progress ring or seal, and no confetti storms. `prefers-reduced-motion: reduce` turns animation and smooth scrolling off everywhere.

## Accessibility rules

- Text contrast meets AA. The gold used as text is `--gold-ink`.
- Every interaction works with the keyboard. Reordering uses Move up and Move down buttons, and matching uses selects; there is never drag-only input.
- Focus is always visible (`--focus` ring), and there is a skip link on every layout.
- Timers announce warnings through `aria-live`. Feedback is announced politely.
- Diagrams have text equivalents, and the colour of a state is always repeated in text.

## Voice

British English. Calm, precise and respectful. Use second person for learners. No hype, exclamation marks or invented claims. State limits plainly: the credential is not regulated and does not authorise legal advice.
