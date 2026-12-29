-- ALA Briefing: optional audience restriction. NULL or 'all' = every active subscriber;
-- 'not_registered' = only subscribers with no Academy account (so no one who has registered or enrolled).
ALTER TABLE newsletter_campaigns ADD COLUMN audience TEXT;
