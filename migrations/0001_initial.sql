-- Academy of Legal Assistants — initial schema (Cloudflare D1 / SQLite)
-- Applied automatically at runtime by src/lib/server/migrate.ts and compatible with
-- `cf d1 migrations apply` / `wrangler d1 migrations apply`.

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user',              -- user | admin
  status TEXT NOT NULL DEFAULT 'active',          -- active | suspended | deleted
  created_at INTEGER NOT NULL,
  last_login_at INTEGER,
  email_verified_at INTEGER,
  marketing_opt_in INTEGER NOT NULL DEFAULT 0,
  reminders_opt_in INTEGER NOT NULL DEFAULT 1,
  leaderboard_opt_in INTEGER NOT NULL DEFAULT 0,
  pseudonym TEXT,
  weekly_goal_days INTEGER NOT NULL DEFAULT 4,
  streak_freezes INTEGER NOT NULL DEFAULT 0,
  exam_time_multiplier REAL NOT NULL DEFAULT 1,
  accommodation_note TEXT,
  distraction_free INTEGER NOT NULL DEFAULT 0,
  resume_url TEXT,
  stripe_customer_id TEXT,
  unsubscribe_token TEXT
);
CREATE INDEX IF NOT EXISTS idx_users_created ON users(created_at);

CREATE TABLE IF NOT EXISTS login_tokens (
  token_hash TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  name TEXT,
  purpose TEXT NOT NULL,                          -- login | register
  redirect TEXT,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER,
  meta_json TEXT
);
CREATE INDEX IF NOT EXISTS idx_login_tokens_email ON login_tokens(email);

CREATE TABLE IF NOT EXISTS sessions (
  id_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  user_agent TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  window_start INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS enrolments (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  course_id TEXT NOT NULL,
  status TEXT NOT NULL,                           -- active | refunded | revoked
  source TEXT NOT NULL,                           -- stripe | mock | admin
  amount_pence INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'gbp',
  discount_code TEXT,
  provider_ref TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(user_id, course_id)
);

CREATE TABLE IF NOT EXISTS subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  provider_sub_id TEXT UNIQUE,
  plan TEXT NOT NULL,                             -- monthly | annual
  status TEXT NOT NULL,                           -- active | trialing | past_due | canceled | incomplete | unpaid
  current_period_end INTEGER,
  cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
  amount_pence INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  canceled_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_subscriptions_user ON subscriptions(user_id);

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  kind TEXT NOT NULL,                             -- enrolment | subscription
  plan TEXT,
  amount_pence INTEGER NOT NULL,
  refunded_pence INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'gbp',
  status TEXT NOT NULL,                           -- paid | refunded | partially_refunded | failed | disputed
  provider TEXT NOT NULL,                         -- stripe | mock
  provider_ref TEXT,                              -- payment intent / invoice id
  charge_ref TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_payments_created ON payments(created_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_ref ON payments(provider, provider_ref);

CREATE TABLE IF NOT EXISTS payment_events (
  id TEXT PRIMARY KEY,                            -- provider event id (idempotency key)
  type TEXT NOT NULL,
  received_at INTEGER NOT NULL,
  processed_at INTEGER,
  status TEXT NOT NULL,                           -- processed | ignored | failed
  error TEXT
);

CREATE TABLE IF NOT EXISTS discount_codes (
  code TEXT PRIMARY KEY,
  description TEXT,
  percent_off INTEGER,
  amount_off_pence INTEGER,
  product TEXT NOT NULL DEFAULT 'certification',
  max_redemptions INTEGER,
  redemptions INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS lesson_progress (
  user_id TEXT NOT NULL,
  lesson_id TEXT NOT NULL,
  module_id TEXT NOT NULL,
  status TEXT NOT NULL,                           -- started | completed
  position INTEGER NOT NULL DEFAULT 0,
  started_at INTEGER NOT NULL,
  completed_at INTEGER,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, lesson_id)
);

CREATE TABLE IF NOT EXISTS activity_results (
  user_id TEXT NOT NULL,
  activity_id TEXT NOT NULL,
  lesson_id TEXT NOT NULL,
  competency TEXT,
  last_score REAL NOT NULL,
  best_score REAL NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, activity_id)
);

CREATE TABLE IF NOT EXISTS question_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  question_id TEXT NOT NULL,
  module_id TEXT,
  competency TEXT NOT NULL,
  difficulty INTEGER NOT NULL,
  correct INTEGER NOT NULL,
  context TEXT NOT NULL,                          -- check | practice | revision | daily | assessment | exam | revalidation
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_qa_user ON question_attempts(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_qa_user_q ON question_attempts(user_id, question_id);

CREATE TABLE IF NOT EXISTS srs_items (
  user_id TEXT NOT NULL,
  item_id TEXT NOT NULL,
  kind TEXT NOT NULL,                             -- question | flashcard
  ease REAL NOT NULL DEFAULT 2.5,
  interval_days REAL NOT NULL DEFAULT 0,
  reps INTEGER NOT NULL DEFAULT 0,
  lapses INTEGER NOT NULL DEFAULT 0,
  due_at INTEGER NOT NULL,
  last_result INTEGER,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, item_id)
);
CREATE INDEX IF NOT EXISTS idx_srs_due ON srs_items(user_id, due_at);

CREATE TABLE IF NOT EXISTS assessments (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,                             -- module | exam | revalidation | revision
  ref TEXT,                                       -- module id for module assessments
  paper_json TEXT NOT NULL,                       -- question ids + presented option order (server only)
  answers_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL,                           -- in_progress | submitted | expired
  started_at INTEGER NOT NULL,
  deadline_at INTEGER,
  submitted_at INTEGER,
  score REAL,
  passed INTEGER,
  report_json TEXT
);
CREATE INDEX IF NOT EXISTS idx_assess_user ON assessments(user_id, kind, ref);

CREATE TABLE IF NOT EXISTS sim_attempts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  sim_id TEXT NOT NULL,
  seed INTEGER NOT NULL,
  status TEXT NOT NULL,                           -- in_progress | submitted
  answers_json TEXT NOT NULL DEFAULT '{}',
  started_at INTEGER NOT NULL,
  submitted_at INTEGER,
  score REAL,
  task_scores_json TEXT
);
CREATE INDEX IF NOT EXISTS idx_sim_user ON sim_attempts(user_id, sim_id);

CREATE TABLE IF NOT EXISTS xp_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  source_type TEXT NOT NULL,
  source_id TEXT NOT NULL,
  amount INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE(user_id, source_type, source_id)
);
CREATE INDEX IF NOT EXISTS idx_xp_user ON xp_events(user_id, created_at);

CREATE TABLE IF NOT EXISTS activity_days (
  user_id TEXT NOT NULL,
  day TEXT NOT NULL,                              -- YYYY-MM-DD (Europe/London)
  xp INTEGER NOT NULL DEFAULT 0,
  actions INTEGER NOT NULL DEFAULT 0,
  frozen INTEGER NOT NULL DEFAULT 0,              -- 1 = streak freeze consumed for this day
  PRIMARY KEY (user_id, day)
);

CREATE TABLE IF NOT EXISTS user_achievements (
  user_id TEXT NOT NULL,
  achievement_id TEXT NOT NULL,
  unlocked_at INTEGER NOT NULL,
  seen INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, achievement_id)
);

CREATE TABLE IF NOT EXISTS daily_results (
  user_id TEXT NOT NULL,
  day TEXT NOT NULL,
  item_id TEXT NOT NULL,
  correct INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, day)
);

CREATE TABLE IF NOT EXISTS certificates (
  credential_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  course_id TEXT NOT NULL,
  holder_name TEXT NOT NULL,
  issued_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'valid',           -- valid | revoked
  exam_assessment_id TEXT,
  exam_score REAL,
  revoked_at INTEGER,
  revoked_reason TEXT,
  UNIQUE(user_id, course_id)
);

CREATE TABLE IF NOT EXISTS verifications (
  user_id TEXT PRIMARY KEY,
  valid_from INTEGER,
  valid_until INTEGER,
  last_revalidated_at INTEGER,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS revalidations (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  profile_confirmed_at INTEGER,
  code_affirmed_at INTEGER,
  assessment_id TEXT,
  completed_at INTEGER,
  passed INTEGER,
  valid_until INTEGER
);
CREATE INDEX IF NOT EXISTS idx_reval_user ON revalidations(user_id, started_at);

CREATE TABLE IF NOT EXISTS profiles (
  user_id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  headline TEXT,
  years_experience INTEGER NOT NULL DEFAULT 0,
  location TEXT,
  bio TEXT,
  photo_key TEXT,
  experience_summary TEXT,
  employment_json TEXT NOT NULL DEFAULT '[]',
  practice_areas_json TEXT NOT NULL DEFAULT '[]',
  software_json TEXT NOT NULL DEFAULT '[]',
  skills_json TEXT NOT NULL DEFAULT '[]',
  qualifications_json TEXT NOT NULL DEFAULT '[]',
  languages_json TEXT NOT NULL DEFAULT '[]',
  availability TEXT,
  listed INTEGER NOT NULL DEFAULT 0,              -- consent to public listing
  listing_consent_at INTEGER,
  show_name_on_verification INTEGER NOT NULL DEFAULT 1,
  hidden_by_admin INTEGER NOT NULL DEFAULT 0,
  tier TEXT NOT NULL DEFAULT 'free',              -- denormalised: free | certified | active
  credential_id TEXT,
  verified_until INTEGER,
  revalidated_at INTEGER,
  search_text TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_profiles_listed ON profiles(listed, hidden_by_admin, tier);

CREATE TABLE IF NOT EXISTS enquiries (
  id TEXT PRIMARY KEY,
  profile_user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  organisation TEXT,
  email TEXT NOT NULL,
  phone TEXT,
  requirement TEXT NOT NULL,
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new',             -- new | viewed | responded | declined | closed | spam
  ip_hash TEXT,
  created_at INTEGER NOT NULL,
  viewed_at INTEGER,
  responded_at INTEGER,
  response_text TEXT,
  shared_contact INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_enquiries_profile ON enquiries(profile_user_id, created_at);

CREATE TABLE IF NOT EXISTS email_outbox (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  to_email TEXT NOT NULL,
  template TEXT NOT NULL,
  subject TEXT NOT NULL,
  html TEXT NOT NULL,
  text TEXT NOT NULL,
  status TEXT NOT NULL,                           -- sent | logged | failed | suppressed
  provider TEXT,
  provider_id TEXT,
  error TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_outbox_created ON email_outbox(created_at);
CREATE INDEX IF NOT EXISTS idx_outbox_to ON email_outbox(to_email, created_at);

CREATE TABLE IF NOT EXISTS notifications_sent (
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  ref TEXT NOT NULL,
  sent_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, kind, ref)
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT
);

CREATE TABLE IF NOT EXISTS content_overrides (
  item_id TEXT PRIMARY KEY,
  disabled INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_user_id TEXT,
  action TEXT NOT NULL,
  target TEXT,
  detail_json TEXT,
  ip_hash TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at);

CREATE TABLE IF NOT EXISTS analytics_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts INTEGER NOT NULL,
  day TEXT NOT NULL,
  name TEXT NOT NULL,                             -- pageview | register | purchase | ...
  path TEXT,
  visitor TEXT,                                   -- salted daily hash, or consented visitor id
  user_id TEXT,
  referrer TEXT,
  props_json TEXT
);
CREATE INDEX IF NOT EXISTS idx_analytics_day ON analytics_events(day, name);

CREATE TABLE IF NOT EXISTS consent_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  visitor TEXT NOT NULL,
  choice TEXT NOT NULL,                           -- essential | analytics
  policy_version TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS alerts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  severity TEXT NOT NULL,                         -- info | warning | critical
  message TEXT NOT NULL,
  detail_json TEXT,
  created_at INTEGER NOT NULL,
  acknowledged_at INTEGER
);

CREATE TABLE IF NOT EXISTS support_requests (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  email TEXT NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL,                         -- general | billing | data-request | complaint | security | accessibility
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  created_at INTEGER NOT NULL,
  resolved_at INTEGER
);

CREATE TABLE IF NOT EXISTS backups (
  id TEXT PRIMARY KEY,
  object_key TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  tables_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS usage_counters (
  day TEXT NOT NULL,
  metric TEXT NOT NULL,
  value INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, metric)
);
