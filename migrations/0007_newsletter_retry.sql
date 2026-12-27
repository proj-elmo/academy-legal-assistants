-- Failed newsletter sends are retried (up to 3 attempts, an hour apart) instead of being skipped for good.
ALTER TABLE newsletter_sends ADD COLUMN attempts INTEGER NOT NULL DEFAULT 1;
