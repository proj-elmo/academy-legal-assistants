-- Campaign landing pages (/welcome/<slug>): configurable funnels for partners, associations and paid traffic.
-- A campaign may be linked to a partner (partners.id) so the existing referral attribution and commission
-- ledger apply; campaign reporting below works with or without a partner.

CREATE TABLE IF NOT EXISTS campaigns (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  status TEXT NOT NULL,                            -- draft | preview | published | archived
  partner_id TEXT,                                 -- optional: referral attribution through this partner's code
  template TEXT,                                   -- template the campaign was created from
  config_json TEXT NOT NULL,                       -- copy, branding, section order and visibility, CTAs, evidence, FAQ
  experiment_json TEXT,                            -- variants, weights and status (see campaigns.ts)
  preview_token TEXT,
  published_at INTEGER,
  created_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- One row per visitor per day per campaign. visitor is the daily salted hash, or the consented visitor id.
CREATE TABLE IF NOT EXISTS campaign_visits (
  campaign_id TEXT NOT NULL,
  variant TEXT NOT NULL,
  visitor TEXT NOT NULL,
  day TEXT NOT NULL,
  user_id TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (campaign_id, visitor, day)
);
CREATE INDEX IF NOT EXISTS idx_campaign_visits_c ON campaign_visits(campaign_id, created_at);

-- Anonymous interactions on the landing page (CTA clicks, pricing seen), counted once per visitor and kind.
CREATE TABLE IF NOT EXISTS campaign_events (
  campaign_id TEXT NOT NULL,
  variant TEXT NOT NULL,
  visitor TEXT NOT NULL,
  event TEXT NOT NULL,                             -- cta_primary | cta_secondary | cta_pricing | pricing_seen | directory_used | demo_used
  day TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (campaign_id, visitor, event, day)
);
CREATE INDEX IF NOT EXISTS idx_campaign_events_c ON campaign_events(campaign_id, created_at);

-- The campaign an account came from (first campaign wins). Purchases and revenue are reported through this link.
CREATE TABLE IF NOT EXISTS campaign_members (
  user_id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL,
  variant TEXT NOT NULL,
  source TEXT NOT NULL,                            -- register | lesson | checkout | signed-in
  new_account INTEGER NOT NULL DEFAULT 0,
  joined_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_campaign_members_c ON campaign_members(campaign_id, joined_at);

-- Free lessons begun from a campaign (carried in the page URL, so no cookie is needed).
ALTER TABLE free_lesson_attempts ADD COLUMN campaign_id TEXT;
ALTER TABLE free_lesson_attempts ADD COLUMN campaign_variant TEXT;
CREATE INDEX IF NOT EXISTS idx_free_attempts_campaign ON free_lesson_attempts(campaign_id, started_at);
