-- Which prepared email file (content/email/<key>.md) a campaign was created from, so each is created once.
ALTER TABLE newsletter_campaigns ADD COLUMN prepared_key TEXT;
CREATE INDEX IF NOT EXISTS idx_newsletter_campaigns_prepared ON newsletter_campaigns (prepared_key);
