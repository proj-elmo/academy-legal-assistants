-- Search Console: connection through a Google account (OAuth), as an alternative to a service account.
-- One row. The refresh token is encrypted with a key derived from the OAuth client secret. Not backed up.
CREATE TABLE IF NOT EXISTS gsc_auth (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  email TEXT,
  refresh_token_enc TEXT NOT NULL,
  sites_json TEXT,
  connected_at INTEGER NOT NULL,
  connected_by TEXT
);
