-- ALA Insights: editorial publishing, semantic SEO registry, internal link graph, newsletter and agent access.
-- Public URLs are flat: /insights and /insights/<slug>. Categories, tags, series, authors and clusters are
-- CMS attributes only and never part of an article's URL.

-- Taxonomy -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ins_categories (
  id TEXT PRIMARY KEY,                 -- stable id, also the ?category= filter value
  name TEXT NOT NULL,
  description TEXT,
  sort INTEGER NOT NULL DEFAULT 0,
  archived INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS ins_tags (
  id TEXT PRIMARY KEY,                 -- slug, the ?tag= filter value
  name TEXT NOT NULL,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'active', -- active | archived | merged
  merged_into TEXT,                    -- tag id when status = merged
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS ins_series (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  archived INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS ins_authors (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'team',   -- team | author | contributor | reviewer | guest | institution
  role_title TEXT,                     -- e.g. "Editorial team" (never an invented credential)
  bio TEXT,
  expertise_json TEXT,                 -- ["Legal technology", ...]
  links_json TEXT,                     -- [{label, url}]
  image_id TEXT,
  verified_at INTEGER,                 -- set by an administrator once identity/credentials are confirmed
  archived INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- Semantic architecture --------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS seo_clusters (
  id TEXT PRIMARY KEY,                 -- e.g. legal-assistant-careers
  name TEXT NOT NULL,
  description TEXT,
  parent_id TEXT,
  cornerstone_page_id TEXT,            -- seo_pages.id
  entities_json TEXT,                  -- professional entities and concepts the cluster covers
  questions_json TEXT,                 -- user questions the cluster should answer
  sort INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- One record per indexable (or planned) public page: the search intent ownership registry.
CREATE TABLE IF NOT EXISTS seo_pages (
  id TEXT PRIMARY KEY,                 -- stable page id: "page:/qualification" or "article:<article id>"
  url TEXT NOT NULL UNIQUE,            -- canonical path, e.g. /insights/how-to-become-a-legal-assistant
  title TEXT NOT NULL,
  page_type TEXT NOT NULL,             -- article | commercial | educational | hub | directory | partnership | affiliate | legal | utility
  source TEXT NOT NULL DEFAULT 'static', -- static (code page) | article (ins_articles) | planned
  article_id TEXT,
  primary_topic TEXT,
  primary_intent TEXT,                 -- informational | commercial | transactional | navigational
  primary_query TEXT,
  related_queries_json TEXT,
  secondary_intents_json TEXT,
  audience TEXT,
  entities_json TEXT,
  cluster_id TEXT,
  cornerstone_page_id TEXT,            -- the cornerstone this page supports (null for cornerstones)
  is_cornerstone INTEGER NOT NULL DEFAULT 0,
  purpose TEXT,                        -- informational | commercial
  products_json TEXT,                  -- ["certification","complete","membership","cpd","free-lesson"]
  modules_json TEXT,                   -- course module ids
  scope TEXT,
  exclusions TEXT,
  status TEXT NOT NULL DEFAULT 'live', -- live | planned | draft | archived | redirected
  indexable INTEGER NOT NULL DEFAULT 1,
  last_review_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_seo_pages_cluster ON seo_pages(cluster_id);
CREATE INDEX IF NOT EXISTS idx_seo_pages_query ON seo_pages(primary_query);

-- Historical SEO changes (future Search Console joins rely on stable ids plus this history).
CREATE TABLE IF NOT EXISTS seo_changes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  page_id TEXT NOT NULL,
  field TEXT NOT NULL,
  before_value TEXT,
  after_value TEXT,
  actor TEXT,                          -- user id or agent:<token id>
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_seo_changes_page ON seo_changes(page_id, created_at);

-- Articles ---------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ins_articles (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  dek TEXT,                            -- editorial introduction / standfirst
  body_md TEXT NOT NULL DEFAULT '',    -- Markdown with approved embed directives (see insights-render.ts)
  format TEXT NOT NULL DEFAULT 'article', -- see INSIGHT_FORMATS
  category_id TEXT,
  series_id TEXT,
  status TEXT NOT NULL DEFAULT 'idea', -- idea | planned | draft | fact-check | review | approved | scheduled | published | update-required | archived
  author_ids_json TEXT,                -- ordered author ids (default: the editorial team)
  reviewer_ids_json TEXT,              -- only people who actually reviewed the article
  featured_image_id TEXT,
  hero_layout TEXT,                    -- optional template variant
  seo_title TEXT,
  seo_description TEXT,
  og_image_id TEXT,
  noindex INTEGER NOT NULL DEFAULT 0,
  takeaways_json TEXT,                 -- ["..."]
  sources_json TEXT,                   -- [{id,title,publisher,url,accessed,note}]
  jurisdictions_json TEXT,             -- ["England and Wales", ...]
  competencies_json TEXT,
  modules_json TEXT,                   -- associated course module ids
  products_json TEXT,                  -- associated products (free-lesson, certification, complete, membership, cpd, ...)
  related_overrides_json TEXT,         -- editor-pinned related article slugs
  sponsor_json TEXT,                   -- {name, kind: sponsored|partner|institutional, disclosure}
  research_json TEXT,                  -- research report extras: {summary, methodology, limitations, charts:[...], press}
  interview_json TEXT,                 -- interview extras: {subject, subjectRole}
  reading_minutes INTEGER,
  word_count INTEGER,
  published_at INTEGER,
  substantive_update_at INTEGER,       -- last substantive update shown to readers (never bumped for trivial edits)
  scheduled_at INTEGER,
  review_interval_days INTEGER,
  next_review_at INTEGER,
  check_exceptions_json TEXT,          -- {checkId: reason}
  revision INTEGER NOT NULL DEFAULT 0,
  preview_token TEXT,
  created_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  archived_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_ins_articles_status ON ins_articles(status, published_at);
CREATE INDEX IF NOT EXISTS idx_ins_articles_category ON ins_articles(category_id, status);

CREATE TABLE IF NOT EXISTS ins_article_tags (
  article_id TEXT NOT NULL,
  tag_id TEXT NOT NULL,
  PRIMARY KEY (article_id, tag_id)
);
CREATE INDEX IF NOT EXISTS idx_ins_article_tags_tag ON ins_article_tags(tag_id);

CREATE TABLE IF NOT EXISTS ins_revisions (
  id TEXT PRIMARY KEY,
  article_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  snapshot_json TEXT NOT NULL,         -- full article row + tags at that revision
  substantive INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  actor TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE(article_id, revision)
);

-- Semantic content briefs (required before drafting).
CREATE TABLE IF NOT EXISTS ins_briefs (
  id TEXT PRIMARY KEY,
  article_id TEXT,                     -- may exist before the article
  proposed_slug TEXT NOT NULL,
  brief_json TEXT NOT NULL,            -- see InsightBrief in insights.ts
  status TEXT NOT NULL DEFAULT 'draft',-- draft | approved | superseded
  created_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ins_briefs_slug ON ins_briefs(proposed_slug);

-- Content proposals and the overlap decision for each.
CREATE TABLE IF NOT EXISTS ins_proposals (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  proposed_slug TEXT,
  primary_query TEXT,
  primary_intent TEXT,
  cluster_id TEXT,
  rationale TEXT,
  overlap_json TEXT,                   -- deterministic overlap report at proposal time
  recommendation TEXT,                 -- create | expand | update | merge | reposition | consolidate | reject
  target_page_id TEXT,                 -- page to expand/update/merge into
  status TEXT NOT NULL DEFAULT 'open', -- open | accepted | rejected | done
  created_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- Interactive exercises embedded with {{exercise:<id>}}. Answers stay on the server.
CREATE TABLE IF NOT EXISTS ins_exercises (
  id TEXT PRIMARY KEY,                 -- slug-like id
  kind TEXT NOT NULL,                  -- choice | multi | sequence | doc-review | sort
  title TEXT,
  spec_json TEXT NOT NULL,             -- full spec incl. answers and feedback (never sent whole to the client)
  article_id TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- Images and other editorial assets (stored in R2 or under /public).
CREATE TABLE IF NOT EXISTS ins_images (
  id TEXT PRIMARY KEY,
  r2_key TEXT,                         -- R2 object key, served by /insights-media/<id>
  path TEXT,                           -- or a site path (e.g. /insights/img/...svg)
  title TEXT NOT NULL,
  alt TEXT NOT NULL,
  caption TEXT,
  source TEXT,                         -- original | academy-screenshot | licensed | contributor
  licence TEXT,                        -- licence / usage rights
  attribution TEXT,
  width INTEGER,
  height INTEGER,
  mime TEXT,
  bytes INTEGER,
  variants_json TEXT,
  created_by TEXT,
  created_at INTEGER NOT NULL
);

-- Approved permanent redirects for changed slugs.
CREATE TABLE IF NOT EXISTS ins_redirects (
  from_slug TEXT PRIMARY KEY,
  to_slug TEXT NOT NULL,
  reason TEXT,
  approved_by TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

-- Internal link graph ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS seo_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_page_id TEXT NOT NULL,
  source_url TEXT NOT NULL,
  dest_url TEXT NOT NULL,              -- normalised path (no origin, no query/hash unless meaningful)
  dest_page_id TEXT,
  anchor TEXT,
  location TEXT NOT NULL,              -- body | related | cta | nav | footer | sidebar | embed
  link_type TEXT NOT NULL,             -- contextual | cornerstone | supporting | cross-cluster | commercial | educational | related | navigational | cta
  relevance REAL,
  rel TEXT,                            -- e.g. sponsored nofollow
  dest_status TEXT,                    -- ok | missing | redirect | unpublished | archived | noncanonical
  validated_at INTEGER,
  captured_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_seo_links_source ON seo_links(source_page_id);
CREATE INDEX IF NOT EXISTS idx_seo_links_dest ON seo_links(dest_url);

CREATE TABLE IF NOT EXISTS seo_link_recs (
  id TEXT PRIMARY KEY,
  source_page_id TEXT NOT NULL,
  dest_page_id TEXT NOT NULL,
  location_hint TEXT,                  -- heading or paragraph excerpt where the link fits
  anchor TEXT,
  reason TEXT,
  score REAL,
  kind TEXT,                           -- outbound-new | inbound-new | cornerstone | commercial | cluster | cross-cluster
  status TEXT NOT NULL DEFAULT 'proposed', -- proposed | accepted | rejected | implemented | stale
  created_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(source_page_id, dest_page_id)
);

-- Potential semantic / search-intent conflicts (never "confirmed cannibalisation" without search data).
CREATE TABLE IF NOT EXISTS seo_conflicts (
  id TEXT PRIMARY KEY,
  page_a TEXT NOT NULL,
  page_b TEXT NOT NULL,
  kind TEXT NOT NULL,                  -- same-query | intent-overlap | content-similarity | title-similarity | commercial-competition
  score REAL,
  evidence_json TEXT,
  recommendation TEXT,
  status TEXT NOT NULL DEFAULT 'open', -- open | accepted-difference | actioned | dismissed
  note TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(page_a, page_b, kind)
);

-- Audit / maintenance findings shown as review queues.
CREATE TABLE IF NOT EXISTS seo_findings (
  id TEXT PRIMARY KEY,                 -- deterministic: <kind>:<page>[:<detail>]
  kind TEXT NOT NULL,                  -- broken-link | redirect-chain | orphan | no-contextual-inbound | deep-page | underlinked-cornerstone | underlinked-commercial | isolated-cluster | duplicate-links | repetitive-anchor | link-to-archived | link-to-unpublished | missing-metadata | review-due | broken-reference | missing-cornerstone | incomplete-intent | open-recommendations
  page_id TEXT,
  severity TEXT NOT NULL DEFAULT 'info', -- info | warning | error
  detail_json TEXT,
  status TEXT NOT NULL DEFAULT 'open', -- open | resolved | dismissed
  first_seen_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_seo_findings_kind ON seo_findings(kind, status);

-- Homepage curation ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ins_curation (
  slot TEXT PRIMARY KEY,               -- featured | featured-layout | editors-picks | career-guides | interactive | research | ...
  value_json TEXT NOT NULL,
  updated_by TEXT,
  updated_at INTEGER NOT NULL
);

-- Newsletter: ALA Briefing ------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS newsletter_subscribers (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT,
  status TEXT NOT NULL DEFAULT 'pending', -- pending | active | unsubscribed | bounced
  prefs_json TEXT,                     -- topics the subscriber chose
  source TEXT,                         -- e.g. insights-home, article:<slug>, account
  source_ref TEXT,                     -- partner code if referred
  consent_text TEXT,
  consent_at INTEGER,
  ip_hash TEXT,
  verify_token_hash TEXT,
  unsubscribe_token TEXT NOT NULL,
  user_id TEXT,
  created_at INTEGER NOT NULL,
  confirmed_at INTEGER,
  unsubscribed_at INTEGER
);
CREATE TABLE IF NOT EXISTS newsletter_campaigns (
  id TEXT PRIMARY KEY,
  subject TEXT NOT NULL,
  preheader TEXT,
  intro_md TEXT,
  article_ids_json TEXT,
  topics_json TEXT,                    -- send only to subscribers with these topics (empty = all)
  status TEXT NOT NULL DEFAULT 'draft',-- draft | scheduled | sending | sent | cancelled
  scheduled_at INTEGER,
  started_at INTEGER,
  sent_at INTEGER,
  recipients INTEGER NOT NULL DEFAULT 0,
  sent_count INTEGER NOT NULL DEFAULT 0,
  web_article_id TEXT,                 -- optional web edition published as an Insights article
  created_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS newsletter_sends (
  campaign_id TEXT NOT NULL,
  subscriber_id TEXT NOT NULL,
  status TEXT NOT NULL,                -- sent | suppressed | failed
  sent_at INTEGER NOT NULL,
  PRIMARY KEY (campaign_id, subscriber_id)
);

-- Research --------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS research_projects (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  summary TEXT,
  methodology TEXT,
  survey_json TEXT,                    -- questions (aggregate reporting only)
  min_responses INTEGER NOT NULL DEFAULT 100,
  status TEXT NOT NULL DEFAULT 'planning', -- planning | collecting | closed | analysing | published | abandoned
  article_id TEXT,
  opens_at INTEGER,
  closes_at INTEGER,
  created_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS research_responses (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  answers_json TEXT NOT NULL,          -- no names or emails; free text is reviewed before any quotation
  consent_at INTEGER NOT NULL,
  ip_hash TEXT,
  partner_code TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_research_responses_project ON research_responses(project_id);

-- Editorial analytics roll-up (from analytics_events; raw events keep their own retention).
CREATE TABLE IF NOT EXISTS ins_daily (
  day TEXT NOT NULL,
  article_id TEXT NOT NULL,
  views INTEGER NOT NULL DEFAULT 0,
  visitors INTEGER NOT NULL DEFAULT 0,
  organic INTEGER NOT NULL DEFAULT 0,  -- landings with a search-engine referrer
  landings INTEGER NOT NULL DEFAULT 0,
  engaged_seconds INTEGER NOT NULL DEFAULT 0,
  read_50 INTEGER NOT NULL DEFAULT 0,
  read_90 INTEGER NOT NULL DEFAULT 0,
  link_clicks INTEGER NOT NULL DEFAULT 0,
  exercise_starts INTEGER NOT NULL DEFAULT 0,
  exercise_completions INTEGER NOT NULL DEFAULT 0,
  newsletter_signups INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, article_id)
);

-- Authorised agents ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS agent_tokens (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  scopes_json TEXT NOT NULL,           -- see AGENT_SCOPES
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER,
  expires_at INTEGER,
  revoked_at INTEGER
);

-- Initial editorial categories and the default attribution.
INSERT OR IGNORE INTO ins_categories (id, name, description, sort) VALUES
  ('careers', 'Careers & Qualifications', 'Entering and progressing in legal support roles in England and Wales.', 1),
  ('practical-skills', 'Practical Legal Skills', 'The day-to-day craft of legal support: files, correspondence, deadlines and documents.', 2),
  ('legal-technology', 'Legal Technology', 'The systems and tools that shape modern legal support work.', 3),
  ('professional-development', 'Professional Development', 'Learning, CPD, competence and judgement over a career.', 4),
  ('remote-working', 'Remote Legal Working', 'Supporting law firms securely and effectively from anywhere.', 5),
  ('legal-workplace', 'The Legal Workplace', 'How law firms are organised and how legal teams work together.', 6),
  ('industry', 'Industry Insights', 'Analysis and original research on the legal support profession.', 7),
  ('academy-news', 'Academy News', 'Announcements from the Academy of Legal Assistants.', 8);
INSERT OR IGNORE INTO ins_authors (id, name, kind, role_title, bio, created_at, updated_at) VALUES
  ('editorial-team', 'Academy of Legal Assistants Editorial Team', 'team', 'Editorial team',
   'Articles written and maintained by the Academy''s editorial team. Professional education, not legal advice.',
   CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000);

-- Editorial roles beyond site administrators: editors (review, approve, publish) and contributors (own drafts).
CREATE TABLE IF NOT EXISTS ins_staff (
  user_id TEXT PRIMARY KEY,
  role TEXT NOT NULL,                  -- editor | contributor
  created_by TEXT,
  created_at INTEGER NOT NULL
);

-- Proposed amendments to existing articles (bidirectional linking, corrections). Applied only after approval
-- unless settings.insights.linkAmendments = 'direct' and the change is a minor link insertion.
CREATE TABLE IF NOT EXISTS ins_amendments (
  id TEXT PRIMARY KEY,
  article_id TEXT NOT NULL,
  kind TEXT NOT NULL,                  -- link | text
  find_text TEXT NOT NULL,             -- exact text in body_md to replace (must occur once)
  replace_text TEXT NOT NULL,
  rec_id TEXT,                         -- seo_link_recs.id when it implements a recommendation
  reason TEXT,
  status TEXT NOT NULL DEFAULT 'proposed', -- proposed | approved | applied | rejected | stale
  proposed_by TEXT,
  decided_by TEXT,
  created_at INTEGER NOT NULL,
  decided_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_ins_amendments_article ON ins_amendments(article_id, status);
