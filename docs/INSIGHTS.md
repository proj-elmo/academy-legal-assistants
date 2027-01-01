# ALA Insights: architecture, workflows and SEO intelligence

ALA Insights is the Academy's editorial library at `/insights`. This document covers how it fits
together, the editorial and linking workflows, the mandatory checks, roles, maintenance jobs, the
analytics model and its limits, and manual Search Console verification.

Related documents:

- `docs/INSIGHTS_API.md`: agent API and CLI;
- `docs/INSIGHTS_CONTENT_FORMAT.md`: article file format;
- `docs/SEMANTIC_ARCHITECTURE.md`: the topical architecture and its conventions.

Everything here is deterministic. There is no runtime AI, no paid service and no third-party script.
Search Console data is read only by the warehouse sync (§8) and shown on its own admin page. Overlap, similarity and link scores are text statistics (TF-IDF cosine, phrase and
entity overlap). They indicate *potential* issues for an editor to judge. They are not search-engine data
and are never presented as rankings, traffic estimates or "authority" scores.

## 1. Architecture

| Layer | Where |
|---|---|
| Content source | `content/insights/architecture.json` and `content/insights/articles/*.md` (read-only for the platform; imported) |
| Foundation | `src/lib/server/insights.ts`: articles, revisions, the registry (`seo_pages`), change history (`seo_changes`), link capture (`seo_links`) |
| Checks and publishing | `src/lib/server/insights-checks.ts`: `runChecks`, `publishArticle`, `publishDue` |
| Overlap | `src/lib/server/seo-overlap.ts` and `src/lib/engine/text.ts` |
| Registry import and topical map | `src/lib/server/seo-registry.ts` |
| Link graph, recommendations, amendments, bidirectional linking, link plan | `src/lib/server/seo-links.ts` and `src/lib/engine/seo-graph.ts` (pure helpers) |
| Audit and conflict scan | `src/lib/server/seo-audit.ts` |
| Editorial analytics and attribution | `src/lib/server/insights-analytics.ts` |
| Scheduled jobs | `src/lib/server/insights-jobs.ts` (`insightsHourly`, `insightsDaily`, run by `src/lib/server/cron.ts`) |
| Agent API | `src/pages/api/insights/v1/*` and `src/lib/server/insights-api.ts`, authorised by `requireActor` in `agent-auth.ts` |
| SEO dashboards | `src/pages/admin/insights/seo/*` (forms post to `action.ts`) |
| Partner surfaces | `src/lib/server/insights-partner.ts`: the affiliate link builder and "Recommended reading" on co-branded partner pages |

### The registry

Every indexable URL has one `seo_pages` row. That includes static pages (`page:/qualification`),
articles (`article:<id>`) and planned pages. The row records:

- primary topic, intent and query, and related queries;
- audience and entities;
- cluster, cornerstone and purpose;
- products and modules;
- scope and exclusions.

This is the **intent ownership** record: one URL owns one primary intent.

### Edit protection

Every registry and cluster change is written to `seo_changes` with its actor. Clusters use the page id
`cluster:<id>`.

- Imports write as `import:<actor>`.
- A field is **locked** when its latest change was not made by an import. That covers an editor in
  the admin, an agent `PATCH`, and so on.
- A re-import never overwrites a locked field. It reports the field as "kept (edited by a person)".
- Tags and series are created if missing and never renamed by an import.
- Proposals are refreshed only while they are still open and were created by an import.

## 2. Workflows

### Planning

1. Run the overlap check: `POST /plan/overlap`, `insights-cli plan`, or **Opportunities → New brief**.
   It compares the topic, query, intent and body with every registry page. The result is a
   recommendation: `create`, `expand`, `update`, `merge`, `reposition`, `consolidate` or `reject`.
2. A brief records the primary topic, intent and query, entities, audience, coverage, exclusions,
   cornerstone, supporting and commercial pages, outbound links, inbound opportunities and overlap
   notes.
3. Coverage gaps on the topical map are cluster questions that no live or pipeline page answers well
   (best phrase match below 0.34). Gaps link to **Opportunities**.

### Drafting and review

Agents and writers create drafts (via import, the API or the CMS) and submit them for review. Editors
approve them in the CMS. Agents cannot publish while `settings.insights.agentPublish = "disabled"`, which
is the default.

### Publishing and bidirectional linking

`publishArticle` runs the checks, publishes the article, then calls `onArticlePublished`. The call is
guarded and never blocks publication. The hourly job does the same for scheduled articles that went live.

1. **Outbound.** If the article does not link to its cluster cornerstone, or to any live sibling in
   its cluster, a recommendation is recorded. Where a sentence in its body can carry the link, an
   amendment is proposed too.
2. **Inbound.** Up to 5 live pages are chosen as sources. The target is 3 to 5 contextual inbound links.
   - Pages the writer suggested in the brief (`inboundOpportunities`) come first, using the writer's
     anchor where it appears in the source text.
   - The rest are the engine's best candidates.
   - For each source article, an amendment inserts the link into one unique sentence that already
     contains a suitable phrase. Headings, tables, code, images, directives and existing links are never
     touched.
   - Static pages get recommendations only, because they are edited in code.
3. **Amendments** are applied by an administrator. Applying one creates a **new revision** with the
   note `Internal link <id>: …`, so it is visible and reversible in the revision history.
   - If the article text changed since the proposal, the amendment is marked stale.
   - When `settings.insights.linkAmendments = "direct"`, link-only amendments are applied at once.
     They are still recorded as revisions.
4. The run is audited as `insights.bidirectional_linking`.

### Updating a published article from its file

Imports never touch a live article. An administrator can update one from its content file with
`POST /api/admin/insights/articles` (JSON: `action: "import-live"`, `file`, optional `note`), using an
admin session. The slug and status are kept and the change is saved as a revision with the note. The
pre-publication checks are then re-run. If a blocking check fails, the previous revision is restored
and the response says `reverted` with the failing checks. Each update is audited as
`insights.article_live_updated` or `insights.article_live_update_reverted`.

### Publishing a linked set together

Articles that link to each other cannot pass the render check one at a time while the others are unpublished. Select them in Admin → Insights → Articles and use **Publish selected together** (`publishBatch` in `insights-checks.ts`): every check still runs, and only links between members of the batch count as live. For large batches on the Workers free plan, send the batch in small parts (the API takes the whole set in `batch` and the part to handle in `ids`).

### Recommendation engine

Candidates are scored deterministically:

- topical cosine 45%, phrase similarity 20%, shared entities 10%;
- bonuses for the same cluster, the cornerstone relationship (both directions), a commercial or
  educational next step with a shared product, and shared modules;
- a "mentions" bonus when the source text already contains the destination's phrase;
- commercial-to-commercial links are halved.

A minimum score of 0.28 applies, with at most 5 recommendations per source page.

- Anchors are varied across sources and prefer phrases already present in the source.
- Rejected recommendations are never reopened.
- Recommendations no longer produced become `stale`, and ones now present in the content become
  `implemented`.

### Link plan before publication

`GET /links/plan` (or `insights-cli links --plan`) projects the graph as if every pipeline article were
live. It reports projected orphans, under-linked articles, the state of each brief's suggested inbound
links, and extra engine sources. It writes nothing.

## 3. Mandatory checks

`runChecks` in `insights-checks.ts` runs these checks. Blocking checks must pass, or carry a recorded
editor exception, before publication.

| Check | Blocking |
|---|---|
| Unique canonical `/insights/<slug>` URL | yes |
| Primary search intent and query defined | yes |
| Existing page ownership reviewed (overlap assessed) | yes |
| Topic cluster assigned | yes |
| Cornerstone relationship established | yes |
| Semantic content brief exists | yes |
| Contextual internal links included | yes |
| Inbound link opportunities identified | yes |
| Commercial relationships considered | no |
| Educational relationships considered | no |
| SEO metadata complete | yes |
| Factual claims supported by sources | yes |
| Accurate author attribution | yes |
| Image usage rights established | yes |
| Substantive educational value | yes |
| Interactive components valid | yes |
| Renders cleanly (accessibility and technical) | yes |
| No unresolved material conflicts | yes |

The "no unresolved material conflicts" check reads `seo_conflicts`. A high-level open conflict blocks
publication until an editor records a decision (accepted difference, actioned or dismissed) with a note.

## 4. Audit findings and conflicts

`runAudit()` builds the link graph from captured article links and crawled static pages, then records
findings with deterministic ids (`kind:page[:detail]`). Findings no longer detected are resolved
automatically. Dismissed findings stay dismissed.

| Kind | Meaning |
|---|---|
| `broken-link` | Internal link to a missing page (a crawler-validated 2xx is trusted) |
| `redirect-chain` | Internal link that goes through a redirect |
| `link-to-unpublished` | Link to an article that is not live |
| `link-to-archived` | Link to archived content |
| `noncanonical-link` | Trailing slash, upper case, or a query on an article URL |
| `orphan` | Live page with no inbound internal link (static pages only after a crawl) |
| `no-contextual-inbound` | Live article with no inbound link from body text |
| `deep-page` | More than `maxClickDepth` (default 3) clicks from `/` or `/insights` |
| `underlinked-cornerstone` | Cornerstone with fewer than 3 contextual inbound links |
| `underlinked-commercial` | Commercial page with fewer than 2 inbound links |
| `isolated-cluster` | Cluster with no links to or from other clusters |
| `duplicate-links` | The same destination linked 2 or more times from one body |
| `repetitive-anchor` | The same anchor used for one destination from 3 or more pages |
| `missing-metadata` | Missing or weak title, description or metadata |
| `incomplete-intent` | Registry intent ownership fields incomplete |
| `missing-cornerstone` | Cluster without a cornerstone |
| `review-due` | Article past its review date |
| `broken-reference` | Cited external source unreachable (recorded by `insights-cli sources`) |

The **conflict scan** (`runConflictScan`) compares pairs of live and pipeline pages. It skips utility
and legal pages. The conflict kinds are:

- `same-query`;
- `intent-overlap`;
- `content-similarity`;
- `title-similarity`;
- `commercial-competition`.

Medium-level matches need a concrete signal: query, body or title similarity, commercial competition or an
intent clash. A decided conflict reopens only if its score rises by 0.15 or more. Undecided conflicts
that are no longer detected are removed after a complete scan. The scan never merges, redirects or
unpublishes anything. Every decision is an editor's.

Known limitation: query similarity works on content words. Short related queries that share one word
after domain words are removed can score as the "same query". For example, "legal assistant IT skills"
and "legal assistant key skills" both reduce to "skills". Editors should record an accepted difference
where the intents are clearly distinct.

## 5. Roles

| Role | Can |
|---|---|
| Administrator (signed in) | Everything, including applying amendments, deciding conflicts, editing the registry, running jobs and managing agent tokens and settings |
| Agent token | Only its scopes (see `docs/INSIGHTS_API.md`). Never publishes while `agentPublish = disabled`. Cannot apply amendments or decide conflicts. Cannot change live articles except by proposing amendments |
| Scheduled jobs (`system:*`) | Publish due scheduled articles, propose links, roll up analytics, audit. Never changes an article's status otherwise |
| Partners and affiliates | Link to live articles only. See curated reading on their co-branded page |

## 6. Maintenance jobs

| Job | Schedule | Does |
|---|---|---|
| `insightsHourly` | Hourly cron | Publishes due scheduled articles (`publishDue`), then runs bidirectional linking for up to 10 newly live articles |
| `insightsDaily` | Daily cron | Rolls up analytics for today and the previous 3 days. Recomputes link recommendations (12 s budget), runs the audit, then the conflict scan if under 20 s have elapsed. Returns a summary in the cron log |

Every job can also be run from **Admin → Insights → SEO → Maintenance**: audit, recommendations,
conflict scan, 7-day analytics roll-up, and crawl.

Recommended routine:

1. **Weekly:** review open findings and conflicts, apply or reject proposed amendments, and work through
   `review-due` articles.
2. **After deploying static-page changes:** run `insights-cli crawl` (or **Crawl now**) so static links
   and orphan status are current.
3. **Monthly:** run `insights-cli sources` to check cited sources, and re-import the architecture after
   each architectural review. Edits made in the admin are preserved.

### Running the analysis on the Workers free plan

A free-plan Worker gets about 10 ms of CPU per request. A full-site link audit, recommendation pass or conflict scan needs far more, so by default (`settings.insights.analysis = "offline"`) the daily cron only rolls up analytics. Run the analysis from any machine with the repository checked out:

```bash
ALA_AGENT_TOKEN=ala_agt_... node scripts/insights-cli.mjs --base https://<site> crawl
ALA_AGENT_TOKEN=ala_agt_... node scripts/insights-cli.mjs --base https://<site> analyse
```

`analyse` downloads a snapshot of the tables the analysis reads (`GET /api/insights/v1/seo/snapshot`), runs the same server modules under Node against an in-memory SQLite copy (`scripts/offline/`), and uploads only `seo_findings`, `seo_conflicts` and `seo_link_recs` (`POST /seo/results`). It needs the `seo` scope. On Workers Paid, set the analysis setting to "worker" and the daily cron runs it instead. Per-request paths (article rendering, related articles, checks, publish-time linking) use per-isolate caches; `scripts/offline/bench.ts` measures them. Cold isolates can still exceed 10 ms on publish, so production editorial use should run on Workers Paid (founder approval).

## 7. Analytics model and limits

Data comes only from the first-party `analytics_events` table. Reader events come from
`/api/insights/event`:

- `ins_view` (with `articleId`, `landing`, `organic`);
- `ins_engaged` (seconds, capped at 30 min);
- `ins_read_50` and `ins_read_90`;
- `ins_link_click`;
- `ins_exercise_start` and `ins_exercise_complete`;
- `newsletter_subscribe` with a source article.

These are rolled up per article per London day into `ins_daily`. The roll-up is idempotent: each day's
rows are replaced.

**Attribution** (Analytics dashboard, `GET /analytics?attribution=1`):

- Conversions are `free_lesson_start`, `register` and `purchase`. Revenue is the purchase's recorded
  amount.
- Identity is the conversion's visitor id, plus the visitor ids seen on that user's signed-in pageviews.
- A landing is a pageview with an external referrer, or a visitor's first pageview of the day.
- **First touch** is the earliest landing in the 30 days before the conversion. **Last touch** is the
  latest landing before it. Each is credited to an article when that landing was `/insights/<slug>`.

**Limits (stated in the dashboard):**

- Visitor ids are a first-party cookie only with analytics consent. Without consent they are a daily
  hash, so multi-day journeys are not linked.
- There is no cross-device linking.
- Only external referrers are stored, and some browsers strip them, so "organic" is a lower bound.
- Bots are filtered by user agent at collection only.
- At most 400 conversions are evaluated per query.
- This is correlation, not causation. The figures are not comparable with Search Console or any
  third-party tool and are never presented as such.

## 8. Search Console: verification and the warehouse

### Verification and sitemaps (manual)

Verify and monitor the site by hand:

1. In Google Search Console, add a **Domain property** for the production domain. Verify it with the
   DNS TXT record Google provides, in the Cloudflare DNS dashboard. This needs no code change.
   Alternatively, add a URL-prefix property and verify it with the DNS method.
2. Under **Sitemaps**, submit `https://<domain>/sitemap-index.xml` and `https://<domain>/sitemap-insights.xml`. Both
   are listed in `robots.txt`. Check that the count of discovered Insights URLs matches the live articles.
3. Use **URL inspection** on a newly published article to request indexing. Confirm that the canonical
   is the `/insights/<slug>` URL.
4. Monthly, export **Performance → Pages and Queries** as CSV. Compare the queries each page receives
   with its registry `primary_query`. Where two URLs receive impressions for the same query, record it
   against the conflict in **SEO → Conflicts** as evidence. That is the only point at which a
   conflict can be described as observed cannibalisation.
5. Check **Pages → Not indexed** for unexpected exclusions, and **Core Web Vitals** after design
   changes.

### Warehouse (Admin → Overview → Search Console, `/admin/search`)

Search Console keeps 16 months. The platform copies each day into D1 and keeps it for good:

- Tables: `gsc_site` (daily totals), `gsc_page`, `gsc_query` (query by page), `gsc_country`, `gsc_device`,
  with sync state in `gsc_days` (migration `0016_search_console.sql`). Retention jobs never delete them.
- Sync: the hourly job `search-console` (`src/lib/server/search-console.ts`) fetches five days per run,
  newest first, then back through the 480 days Google holds, so the first backfill takes about four days.
  Days are fetched with `dataState: final` and fetched once more after five days. "Fetch now" on the
  page runs a batch straight away.
- Archive: once every day of a month is final, the month is written to R2 as `gsc/YYYY-MM.json.gz`
  (`gsc_archives`). The daily backup includes `gsc_site`, `gsc_days` and `gsc_archives`.
- Access, either of (the Google account is used when both are set up; scope `webmasters.readonly` only):
  - **Connect with Google**: an OAuth client (`GSC_OAUTH_CLIENT_ID`, `GSC_OAUTH_CLIENT_SECRET` secrets;
    redirect URI `/api/admin/search-console/callback`). An admin who owns the property signs in once;
    the refresh token is kept AES-GCM encrypted in `gsc_auth` (not backed up) and can be disconnected.
    Publish the consent screen (or make it Internal) or Google withdraws the token after seven days.
  - a service account with **Restricted** permission on the property, its JSON key in the
    `GSC_SERVICE_ACCOUNT_JSON` secret (token from a signed JWT).
  The property (`sc-domain:…` or a URL prefix) is a setting on the page.
- Exports: daily totals, pages and queries as CSV for any date range.
- Search Console data has no personal data. Its figures are Google's and are not comparable with the
  platform's own analytics; the page says so.

