-- Products, instalments, CPD and the free-lesson conversion funnel.

-- Which product an enrolment bought and how it is being paid for.
ALTER TABLE enrolments ADD COLUMN product TEXT NOT NULL DEFAULT 'certification';  -- certification | complete
ALTER TABLE enrolments ADD COLUMN payment_plan TEXT NOT NULL DEFAULT 'upfront';    -- upfront | instalments
ALTER TABLE enrolments ADD COLUMN instalments_total INTEGER NOT NULL DEFAULT 1;
ALTER TABLE enrolments ADD COLUMN instalments_paid INTEGER NOT NULL DEFAULT 1;
ALTER TABLE enrolments ADD COLUMN instalment_sub_id TEXT;                          -- provider subscription collecting instalments
ALTER TABLE enrolments ADD COLUMN included_membership_months INTEGER NOT NULL DEFAULT 0; -- 12 for ALA Complete
ALTER TABLE enrolments ADD COLUMN included_membership_started_at INTEGER;          -- set when certification is issued

-- Checkout attempts, for abandoned-enrolment recovery and funnel analytics.
CREATE TABLE IF NOT EXISTS checkout_attempts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  product TEXT NOT NULL,              -- certification | complete | membership
  payment_plan TEXT NOT NULL,         -- upfront | instalments | monthly | annual
  amount_pence INTEGER NOT NULL,
  provider TEXT NOT NULL,             -- stripe | mock
  provider_ref TEXT,                  -- checkout session id / mock token
  visitor TEXT,
  created_at INTEGER NOT NULL,
  completed_at INTEGER,
  recovery_sent_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_checkout_user ON checkout_attempts(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_checkout_open ON checkout_attempts(completed_at, created_at);

-- Anonymous free-lesson attempts. The id lives in an HttpOnly cookie and is claimed by the
-- account that registers or signs in from the same browser.
CREATE TABLE IF NOT EXISTS free_lesson_attempts (
  id TEXT PRIMARY KEY,
  lesson TEXT NOT NULL,               -- e.g. first-day
  visitor TEXT,
  user_id TEXT,
  state_json TEXT NOT NULL DEFAULT '{}',   -- server-marked exercise results
  xp INTEGER NOT NULL DEFAULT 0,
  score REAL,
  started_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  completed_at INTEGER,
  claimed_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_free_user ON free_lesson_attempts(user_id);

-- CPD: one row per unit passed. Attempts themselves are assessments of kind 'cpd'.
CREATE TABLE IF NOT EXISTS cpd_completions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  unit_id TEXT NOT NULL,
  assessment_id TEXT,
  score REAL NOT NULL,
  competencies_json TEXT NOT NULL DEFAULT '[]',   -- [{id, correct, total}]
  completed_at INTEGER NOT NULL,
  UNIQUE(user_id, unit_id, completed_at)
);
CREATE INDEX IF NOT EXISTS idx_cpd_user ON cpd_completions(user_id, completed_at);

-- History of annual certification periods: renewals, lapses and reinstatements.
CREATE TABLE IF NOT EXISTS certification_periods (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  starts_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL,
  outcome TEXT,                       -- renewed | lapsed | current
  cpd_completed INTEGER NOT NULL DEFAULT 0,
  reason TEXT,                        -- certified | renewed | reinstated
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_periods_user ON certification_periods(user_id, starts_at);

-- Consent to follow-up messages about the free lesson and enrolment (PECR): separate from reminders.
ALTER TABLE users ADD COLUMN marketing_consent_at INTEGER;
