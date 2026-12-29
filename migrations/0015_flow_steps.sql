-- Email flow steps edited or added in the admin. A row with the key of a step file in
-- content/email/flows/<flow>/ overrides that file; other rows (custom = 1) are extra steps.
CREATE TABLE IF NOT EXISTS flow_steps (
  flow TEXT NOT NULL,
  key TEXT NOT NULL,
  day INTEGER NOT NULL,
  subject TEXT NOT NULL,
  preheader TEXT,
  body TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  custom INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (flow, key)
);
