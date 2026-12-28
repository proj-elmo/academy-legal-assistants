-- Email marketing analytics: why a subscriber left, and anonymous visit counts from each edition's links.
ALTER TABLE newsletter_subscribers ADD COLUMN unsubscribe_reason TEXT; -- link | admin | complaint | bounce
CREATE TABLE IF NOT EXISTS newsletter_clicks (
  campaign_id TEXT NOT NULL,
  day TEXT NOT NULL,                   -- London day, YYYY-MM-DD
  n INTEGER NOT NULL DEFAULT 0,        -- visits arriving from the edition's links (not linked to any person)
  PRIMARY KEY (campaign_id, day)
);
