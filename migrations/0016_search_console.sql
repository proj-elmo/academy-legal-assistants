-- Google Search Console warehouse. Search Console keeps 16 months of data; these tables keep every day
-- the sync has fetched, for as long as the site runs. Rows are never deleted by retention jobs.
-- Dates are Search Console dates (Pacific time). Position is the average position reported for the row;
-- across rows it is combined weighted by impressions.

-- One row per day fetched, with its sync state.
CREATE TABLE IF NOT EXISTS gsc_days (
  date TEXT PRIMARY KEY,               -- YYYY-MM-DD
  status TEXT NOT NULL,                -- done | pending (not yet final at Google) | error
  rows INTEGER NOT NULL DEFAULT 0,     -- query-level rows stored for the day
  fetched_at INTEGER NOT NULL,
  error TEXT
);

-- Whole-site totals per day (includes anonymised queries, so they exceed the sum of query rows).
CREATE TABLE IF NOT EXISTS gsc_site (
  date TEXT PRIMARY KEY,
  clicks INTEGER NOT NULL, impressions INTEGER NOT NULL, position REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS gsc_page (
  date TEXT NOT NULL, page TEXT NOT NULL,
  clicks INTEGER NOT NULL, impressions INTEGER NOT NULL, position REAL NOT NULL,
  PRIMARY KEY (date, page)
);
CREATE INDEX IF NOT EXISTS gsc_page_page ON gsc_page (page, date);

CREATE TABLE IF NOT EXISTS gsc_query (
  date TEXT NOT NULL, query TEXT NOT NULL, page TEXT NOT NULL,
  clicks INTEGER NOT NULL, impressions INTEGER NOT NULL, position REAL NOT NULL,
  PRIMARY KEY (date, query, page)
);
CREATE INDEX IF NOT EXISTS gsc_query_query ON gsc_query (query, date);

CREATE TABLE IF NOT EXISTS gsc_country (
  date TEXT NOT NULL, country TEXT NOT NULL,
  clicks INTEGER NOT NULL, impressions INTEGER NOT NULL, position REAL NOT NULL,
  PRIMARY KEY (date, country)
);

CREATE TABLE IF NOT EXISTS gsc_device (
  date TEXT NOT NULL, device TEXT NOT NULL,
  clicks INTEGER NOT NULL, impressions INTEGER NOT NULL, position REAL NOT NULL,
  PRIMARY KEY (date, device)
);

-- Monthly archive files written to R2 (gsc/YYYY-MM.json.gz) once every day of a month is final.
CREATE TABLE IF NOT EXISTS gsc_archives (
  month TEXT PRIMARY KEY, object_key TEXT NOT NULL, rows INTEGER NOT NULL, bytes INTEGER NOT NULL, created_at INTEGER NOT NULL
);
