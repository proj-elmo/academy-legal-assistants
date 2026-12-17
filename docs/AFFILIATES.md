# Affiliate Programme and Institutional Partnerships

This file explains how the referral, commission and partner system works, how
to operate it, and what still needs approval.

## Data model
These tables are created by migration `migrations/0004_partners.sql`.

| Area | Tables |
| --- | --- |
| Accounts | `partners` (kind `affiliate` or `organisation`), `partner_members` (roles owner/admin/marketer/analyst/group-manager), `partner_invites`, `partner_agreements` |
| Attribution | `referral_links`, `referral_clicks`, `attributions`, `attribution_events`, `order_attributions` |
| Ledger | `commissions` (append-only, idempotent `idem_key`), `commission_events`, `payouts`, `payout_batches` |
| Partnerships | `partner_enquiries`, `partner_pages`, `licence_pools`, `licence_seats`, `access_codes` |
| Operations | `marketing_resources`, `partner_flags`; `discount_codes.partner_id`; `enrolments.licence_pool_id` |

## Attribution (first-party only)
1. **How a referral starts.**
   - A visitor arrives through `/r/<CODE>[?to=/first-day&c=campaign]`, any page
     with `?ref=CODE`, or a co-branded page `/partners/<slug>`.
   - The click is counted with a daily-rotating network hash. Bursts of 30 or
     more clicks an hour from one network, or from bot user agents, are marked
     as suspicious.
2. **How it is remembered.**
   - A referral becomes an `attribution`.
   - The `ala_ref` cookie is set only with analytics consent. Accepting the
     consent banner later still captures the landing referral.
   - Registering through a referral link records it on the account without
     needing a cookie.
3. **At payment.**
   - `resolveOrderReferral` applies the attribution model (last eligible
     referral by default) and each partner's own window.
   - A promotional code tied to a partner takes precedence.
   - Self-referrals are blocked.
   - The result is locked into `order_attributions`, so later instalments pay
     the same partner at the same rate.

## Commission ledger (`src/lib/server/commissions.ts`, rules in `src/lib/engine/commission.ts`)
- **What earns commission.** Each collected payment (the full payment, each
  instalment, and membership only if a rate is set) creates one *accrual* with
  key `accrual:<paymentId>`.
- **How it is calculated.** On the collected amount less VAT, after discounts.
- **Holding and approval.** Accruals stay `pending` until the holding period
  ends. The cron then marks them `approved`.
- **Refunds and chargebacks.** These create negative `refund` or `chargeback`
  rows in proportion to the amount returned. An open dispute moves the accrual
  to `disputed`. If the dispute is won, a `dispute-release` row restores it.
- **Payout batches.** On or after the payout day, the cron prepares a draft
  batch for partners whose approved balance meets their threshold and adds
  their rows as `payable`.
  - An admin approves the batch, exports the CSV and makes the bank transfers.
  - The admin then marks each payout paid. This sends the payout-paid email.
- **Corrections.** Rows are never edited or deleted. Corrections are made with
  adjustment entries.

## Automations (daily cron `partners` job, plus event-driven)
| Trigger | What happens |
| --- | --- |
| Partner signs up | Verification email |
| Verification completed | Auto-approval for low-risk applicants, or a review flag plus the pending email |
| First referral click | First-referral email |
| First enrolment | First-enrolment email |
| Commission approved | Commission-approved email |
| 1st of the month | Monthly summary |
| Payout batch prepared | Payout statement email and admin alert |
| Payout paid | Payout-completion email |
| Terms changed | Terms-changed email |
| Status changed | Suspension or activation email |
| Enquiry submitted | Acknowledgement to the enquirer and notification to the admins |
| Resources updated | New-resources email, sent only to partners who opted in to marketing |

## Fraud and compliance controls
- **Applications.** Risk scoring covers disposable domains, missing channel,
  prohibited methods (bidding on the brand name, cookie stuffing, incentivised
  clicks) and duplicate applications from one network. High-risk applications
  go to human review.
- **Traffic.**
  - Self-referral is blocked at both link and order level.
  - Click-burst and bot detection are in place.
  - Promotional codes are issued only by administrators, from the allowed
    percentages.
- **Claims.** `claimIssues()` checks partner copy for prohibited claims:
  guaranteed jobs or income, accreditation or regulation, endorsement,
  qualification equivalence.
- **Recruitment partners.** These are flagged for legal review. Training must
  stay optional.

## Stripe Connect evaluation
**Recommendation: do not enable Connect now. Keep manual bank-transfer payouts,
which are approved in admin and exported as CSV.**

- **Volume.** Expected volume is low at launch. A monthly batch of a few
  transfers is quick to do by hand, and Connect adds onboarding friction.
  Affiliates would complete Stripe KYC, which is likely to put off small
  creators.
- **Cost.** Connect adds platform fees. When the platform manages pricing,
  Stripe charges per active connected account per month and per payout. Check
  current UK figures at stripe.com/gb/connect/pricing. This is a paid
  infrastructure decision that needs founder approval.
- **Compliance.** Connect would move KYC and the collection of bank details to
  Stripe. That is the main reason to adopt it later, once the programme has
  more than about 20 active payees a month.
- **Migration path.** The ledger already separates `payouts.method`. A
  `stripe-connect` method could create transfers per payout row. No change to
  the commission logic would be needed.

## Items needing approval
- **Legal.**
  - Draft terms, privacy notice, partnership agreement template, brand
    guidelines (`docs/legal/`).
  - Self-billing VAT approach.
  - The recruitment-partner safeguard wording.
  - The use of the analytics-consent category for referral cookies.
- **Commercial.**
  - Tier rates (25/30/35%), threshold (£50), hold (30 days), payout day (5th).
  - Promotional code percentages (5% and 10%).
  - Whether membership renewals ever earn commission.
- **Costs.**
  - Workers Paid, if the bundle exceeds the free plan.
  - Stripe Connect, if adopted.
  - Turnstile is free.
