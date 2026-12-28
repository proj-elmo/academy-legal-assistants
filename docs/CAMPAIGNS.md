# Campaign landing pages

Pages at `/welcome/<address>` for invited audiences and paid traffic, such as legal support
candidates invited by email. They are always `noindex` (meta tag and `X-Robots-Tag`), excluded from the
sitemap, and do not change the site's SEO architecture.

## Running a campaign

1. **Admin → Overview → Campaign pages → New campaign.** Choose a template ("Legal support
   candidates" or "Blank campaign") and an address. The campaign starts as a draft.
2. **Edit.** Everything on the page is data: the partner name and logo, eyebrow, headline, introduction,
   button labels, the copy of each section, benefits, FAQ, approved testimonials, section order and
   visibility, the campaign identifier, and search/sharing text. Copy can use placeholders such as
   `{examPass}` or `{complete}`, which are filled from settings when the page is shown, so prices and
   exam rules never go stale. The editor lists every placeholder.
3. **Preview** with the preview link (drafts and preview status only; add `&v=b` to see a variant).
   Preview visits are never counted.
4. **Publish.** Unpublish or archive at any time; reports are kept.

When a template is improved, **Reset copy to the latest template** in the editor brings an existing
campaign up to date. It replaces the copy, sections and branding, and keeps the address, status,
partner record and experiment.

The Academy has no partnership with Legal Virtual Assistants: the template carries no partner, and
its former template id resolves to "Legal support candidates" for existing campaigns.

Optional: link a **partner record** (an organisation or affiliate). Visits are then credited to the
partner's referral code, and a logo is shown only once the partner's branding is approved.

## What is fixed by the framework

- Every price, instalment, pass mark, question count, time limit and directory field comes from
  `getSettings()` and the content registry.
- Calls to action go to the free lesson (primary), the certification section and checkout. They carry
  `?cx=<address>~<variant>` and, with a partner, `ref`, `c` and `rr=1`. No personal data is placed in
  links.
- Accounts created through a campaign are **not listed in the directory by default**. Candidates can
  tick the box on the registration form or list themselves later.
- Testimonials appear only when marked approved, and the section is hidden while there are none.

## Measurement

The report (Admin → Campaign pages → Report) shows:

- **Funnel:** visitors, free lesson clicks, lessons begun and completed, linked accounts, pricing
  seen, checkouts started and paid enrolments.
- **Revenue:** enrolment and later membership revenue, net of refunds, and revenue per visitor.
- **Lesson drop-off:** how many exercises people completed.
- **Variant table and verdict.**

How it is counted:

- Visits and interactions use the same visitor hash as page analytics. This rotates daily without
  analytics consent.
- An account belongs to the **first** campaign it joined. It joins when it registers, takes the
  lesson, checks out or signs in with a campaign context.
- Purchases and revenue are Stripe-confirmed payments by linked accounts after they joined.

## Experiments

Variants can change the headline, introduction, button labels, hero visual and section order. Section
order lets you test directory or pricing placement.

- Each visitor keeps their variant. The variant is chosen from the visitor hash and, with analytics
  consent, remembered in a cookie.
- The primary measure is paid enrolments per visitor, alongside revenue per visitor.
- No result is called before the minimum days, visitors and paid enrolments per variant are reached.
- Comparisons against variant a are Bonferroni-corrected.
- Nothing is applied automatically: copy the winning settings into the campaign and end the
  experiment.

## Follow-up emails

Follow-ups are sent only with marketing consent and include an unsubscribe link. Each is sent at most
once, and none is sent after the step it encourages is done.

- **Registered, lesson not started** (after a day): `campaign-lesson-invite`.
- **Lesson started, not finished** (after a day): `campaign-lesson-resume`.
- **Lesson completed, not enrolled:** the existing free lesson follow-ups.
- **Checkout started, not paid:** the existing checkout recovery email.

All of these run in the daily `funnel` cron job.

## Not supported

Directory profiles do not show hourly rates, so the page does not mention them as a profile feature.
