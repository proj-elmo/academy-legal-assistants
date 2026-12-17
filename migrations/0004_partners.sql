-- Affiliate programme, institutional partnerships, first-party referral attribution and the commission ledger.
-- Affiliates and organisations share one `partners` table (kind distinguishes them) so attribution, the ledger
-- and payouts work identically for both; their dashboards, terms and permissions stay separate.

CREATE TABLE IF NOT EXISTS partners (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,                              -- affiliate | organisation
  name TEXT NOT NULL,                              -- person (affiliate) or organisation name
  slug TEXT UNIQUE,                                -- organisations: used for /partners/<slug>
  code TEXT NOT NULL UNIQUE,                       -- public referral code (?ref=CODE)
  status TEXT NOT NULL,                            -- unverified | pending | active | suspended | rejected | closed
  contact_email TEXT NOT NULL,
  country TEXT,
  website TEXT,
  channel TEXT,                                    -- primary promotional channel
  audience_type TEXT,
  methods TEXT,                                    -- intended promotional methods (free text)
  org_type TEXT,                                   -- organisations: cpd | professional-body | marketplace | recruitment | publication | university | community | legaltech | other
  risk_score INTEGER NOT NULL DEFAULT 0,
  risk_flags_json TEXT,
  tier TEXT,                                       -- named commission tier (settings.affiliates.tiers)
  commission_bps INTEGER,                          -- individual override in basis points (2500 = 25%)
  terms_json TEXT,                                 -- organisation commercial configuration (see partners/terms.ts)
  terms_version TEXT,
  terms_accepted_at INTEGER,
  email_verified_at INTEGER,
  verify_token_hash TEXT,
  approved_at INTEGER,
  approved_by TEXT,
  status_reason TEXT,
  payout_method TEXT,                              -- manual-bank | stripe-connect (not enabled) | none
  payout_details_json TEXT,                        -- non-secret payout reference (e.g. account name, last 4)
  branding_json TEXT,                              -- organisations: approved logo key and colours
  branding_approved_at INTEGER,
  marketing_consent_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_partners_kind_status ON partners(kind, status);

CREATE TABLE IF NOT EXISTS partner_members (
  partner_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL,                              -- owner | admin | marketer | analyst | group-manager
  created_at INTEGER NOT NULL,
  PRIMARY KEY (partner_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_partner_members_user ON partner_members(user_id);

CREATE TABLE IF NOT EXISTS partner_invites (
  id TEXT PRIMARY KEY,
  partner_id TEXT NOT NULL,
  email TEXT NOT NULL,
  role TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  accepted_at INTEGER,
  created_by TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS referral_links (
  id TEXT PRIMARY KEY,
  partner_id TEXT NOT NULL,
  destination TEXT NOT NULL,                       -- a path on this site, validated against an allow-list
  campaign TEXT,
  label TEXT,
  archived INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_referral_links_partner ON referral_links(partner_id);

-- One row per referral click. Holds no personal data: visitor is the daily-rotating salted hash or the
-- consented first-party visitor id; ip_hash rotates daily and is used only for abuse detection.
CREATE TABLE IF NOT EXISTS referral_clicks (
  id TEXT PRIMARY KEY,
  partner_id TEXT NOT NULL,
  link_id TEXT,
  campaign TEXT,
  destination TEXT,
  visitor TEXT,
  ip_hash TEXT,
  referrer_host TEXT,
  suspicious INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_referral_clicks_partner ON referral_clicks(partner_id, created_at);
CREATE INDEX IF NOT EXISTS idx_referral_clicks_ip ON referral_clicks(ip_hash, created_at);

-- A referral touch held for a visitor (cookie, with consent) or an account. Expires after the window.
CREATE TABLE IF NOT EXISTS attributions (
  id TEXT PRIMARY KEY,
  partner_id TEXT NOT NULL,
  campaign TEXT,
  link_id TEXT,
  source TEXT NOT NULL,                            -- link | code | partner-page | admin
  visitor TEXT,
  user_id TEXT,
  touched_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_attributions_user ON attributions(user_id, touched_at);
CREATE INDEX IF NOT EXISTS idx_attributions_partner ON attributions(partner_id, created_at);

-- Funnel steps of referred visitors (no learner identity is ever shown to partners).
CREATE TABLE IF NOT EXISTS attribution_events (
  id TEXT PRIMARY KEY,
  attribution_id TEXT NOT NULL,
  partner_id TEXT NOT NULL,
  campaign TEXT,
  event TEXT NOT NULL,                             -- free_lesson_start | free_lesson_complete | register | purchase
  product TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE (attribution_id, event)
);
CREATE INDEX IF NOT EXISTS idx_attr_events_partner ON attribution_events(partner_id, created_at);

-- The referral locked to an order when it is first paid. Instalments and refunds follow this row.
CREATE TABLE IF NOT EXISTS order_attributions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  order_key TEXT NOT NULL,                         -- enrolment:<course> | membership:<sub id>
  partner_id TEXT NOT NULL,
  attribution_id TEXT,
  campaign TEXT,
  source TEXT NOT NULL,
  product TEXT,
  plan TEXT,
  discount_code TEXT,
  rate_bps INTEGER NOT NULL,
  fixed_fee_pence INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'eligible',         -- eligible | blocked (self-referral, suspended partner, ...)
  block_reason TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE (user_id, order_key)
);
CREATE INDEX IF NOT EXISTS idx_order_attr_partner ON order_attributions(partner_id, created_at);

-- Append-only commission ledger. Corrections are new adjustment rows; history is never rewritten
-- (only status and payout association move forward).
CREATE TABLE IF NOT EXISTS commissions (
  id TEXT PRIMARY KEY,
  partner_id TEXT NOT NULL,
  order_attribution_id TEXT NOT NULL,
  payment_id TEXT NOT NULL,
  entry_type TEXT NOT NULL,                        -- accrual | refund | chargeback | dispute-release | manual
  idem_key TEXT NOT NULL UNIQUE,                   -- e.g. accrual:<payment id>, refund:<payment id>:<refunded total>
  product TEXT,
  gross_pence INTEGER NOT NULL,                    -- collected amount (inc. VAT) this entry relates to; negative for reversals
  net_pence INTEGER NOT NULL,                      -- eligible net revenue (ex VAT, after discounts); negative for reversals
  rate_bps INTEGER NOT NULL,
  amount_pence INTEGER NOT NULL,                   -- signed commission
  currency TEXT NOT NULL DEFAULT 'gbp',
  status TEXT NOT NULL,                            -- pending | approved | payable | paid | reversed | disputed
  occurred_at INTEGER NOT NULL,
  eligible_at INTEGER NOT NULL,                    -- approval eligibility (end of holding period)
  approved_at INTEGER,
  payout_id TEXT,
  note TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_commissions_partner ON commissions(partner_id, status);
CREATE INDEX IF NOT EXISTS idx_commissions_payment ON commissions(payment_id);

CREATE TABLE IF NOT EXISTS commission_events (
  id TEXT PRIMARY KEY,
  commission_id TEXT NOT NULL,
  from_status TEXT,
  to_status TEXT NOT NULL,
  actor_id TEXT,                                   -- null = automated
  note TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_commission_events_c ON commission_events(commission_id);

CREATE TABLE IF NOT EXISTS payouts (
  id TEXT PRIMARY KEY,
  partner_id TEXT NOT NULL,
  batch_id TEXT,
  period TEXT NOT NULL,                            -- YYYY-MM
  amount_pence INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'gbp',
  status TEXT NOT NULL,                            -- draft | approved | exported | paid | failed | cancelled
  method TEXT,
  reference TEXT,
  created_at INTEGER NOT NULL,
  approved_at INTEGER,
  approved_by TEXT,
  paid_at INTEGER,
  note TEXT
);
CREATE INDEX IF NOT EXISTS idx_payouts_partner ON payouts(partner_id, created_at);

CREATE TABLE IF NOT EXISTS payout_batches (
  id TEXT PRIMARY KEY,
  period TEXT NOT NULL,
  status TEXT NOT NULL,                            -- draft | approved | exported | paid
  total_pence INTEGER NOT NULL,
  count INTEGER NOT NULL,
  created_by TEXT,
  created_at INTEGER NOT NULL,
  approved_by TEXT,
  approved_at INTEGER,
  exported_at INTEGER
);

CREATE TABLE IF NOT EXISTS partner_enquiries (
  id TEXT PRIMARY KEY,
  org_name TEXT NOT NULL,
  website TEXT,
  contact_name TEXT NOT NULL,
  job_title TEXT,
  email TEXT NOT NULL,
  org_type TEXT,
  audience_size TEXT,
  coverage TEXT,
  models TEXT,                                     -- comma-separated partnership models
  message TEXT,
  status TEXT NOT NULL DEFAULT 'new',              -- new | contacted | qualified | converted | declined
  partner_id TEXT,                                 -- set when converted to an organisation account
  notes TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS partner_pages (
  id TEXT PRIMARY KEY,
  partner_id TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL,                            -- draft | preview | published | archived
  config_json TEXT NOT NULL,
  preview_token TEXT,
  published_at INTEGER,
  created_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- Group enrolments: an organisation's licence pool, redeemed by invitation or access code.
CREATE TABLE IF NOT EXISTS licence_pools (
  id TEXT PRIMARY KEY,
  partner_id TEXT NOT NULL,
  product TEXT NOT NULL,                           -- certification | complete
  seats INTEGER NOT NULL,
  price_pence INTEGER NOT NULL DEFAULT 0,          -- agreed price per seat (record only; invoiced outside checkout)
  complimentary INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL,                            -- active | suspended | expired
  expires_at INTEGER,
  share_progress INTEGER NOT NULL DEFAULT 0,       -- learners consent to individual progress reporting
  agreement_ref TEXT,
  created_by TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS licence_seats (
  id TEXT PRIMARY KEY,
  pool_id TEXT NOT NULL,
  email TEXT,
  user_id TEXT,
  status TEXT NOT NULL,                            -- invited | claimed | revoked
  token_hash TEXT,
  share_consent_at INTEGER,
  invited_at INTEGER NOT NULL,
  claimed_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_licence_seats_pool ON licence_seats(pool_id);
CREATE INDEX IF NOT EXISTS idx_licence_seats_user ON licence_seats(user_id);

CREATE TABLE IF NOT EXISTS access_codes (
  code TEXT PRIMARY KEY,
  pool_id TEXT NOT NULL,
  max_uses INTEGER NOT NULL,
  uses INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS marketing_resources (
  id TEXT PRIMARY KEY,
  partner_id TEXT,                                 -- null = available to every approved affiliate/partner
  audience TEXT NOT NULL DEFAULT 'all',            -- all | affiliate | organisation
  category TEXT NOT NULL,                          -- brand | banner | social | video | email | newsletter | caption | campaign | description | guidelines | faq
  title TEXT NOT NULL,
  kind TEXT NOT NULL,                              -- image | text | file | page
  width INTEGER,
  height INTEGER,
  channel TEXT,                                    -- website | newsletter | linkedin | instagram | x | email | print
  body TEXT,                                       -- text resources (copy, captions, templates)
  path TEXT,                                       -- generated asset path on this site (e.g. /partner-assets/...)
  media_key TEXT,                                  -- uploaded asset in R2
  status TEXT NOT NULL DEFAULT 'published',        -- draft | published | archived
  sort INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- Risk and compliance review queue (self-referrals, click spikes, code abuse, risky applications).
CREATE TABLE IF NOT EXISTS partner_flags (
  id TEXT PRIMARY KEY,
  partner_id TEXT,
  kind TEXT NOT NULL,
  severity TEXT NOT NULL,                          -- info | warning | critical
  detail_json TEXT,
  status TEXT NOT NULL DEFAULT 'open',             -- open | dismissed | actioned
  resolved_by TEXT,
  resolved_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_partner_flags_status ON partner_flags(status, created_at);

CREATE TABLE IF NOT EXISTS partner_agreements (
  id TEXT PRIMARY KEY,
  partner_id TEXT NOT NULL,
  title TEXT NOT NULL,
  reference TEXT,
  starts_at INTEGER,
  ends_at INTEGER,
  terms_json TEXT,                                 -- snapshot of the commercial terms agreed
  status TEXT NOT NULL,                            -- draft | active | ended
  created_by TEXT,
  created_at INTEGER NOT NULL
);

ALTER TABLE discount_codes ADD COLUMN partner_id TEXT;
ALTER TABLE enrolments ADD COLUMN licence_pool_id TEXT;
