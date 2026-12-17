# ALA Insights agent API and CLI

The agent API lets writing and SEO agents (and scripts) plan, draft, link, check and audit
Insights content without the admin UI. It is served by the Worker under `/api/insights/v1`.
The same routes accept a signed-in administrator session, which carries every scope.

An agent can never bypass editorial control:

- Imports and agent writes create **drafts only** (`idea`, `planned`, `draft`, `fact-check`, `review`).
- Publishing goes through `publishArticle`. It enforces the mandatory checks and
  `settings.insights.agentPublish`, which is `disabled` by default, so a token with the `publish` scope is
  still refused (403).
- Live, approved, scheduled and archived articles change only through link amendments, and only an
  administrator applies those (or the `direct` amendment mode, see below).
- Every write is recorded in `audit_log` with the agent reference (`agent:<token id>`).

## Authentication

Tokens are created by an administrator in **Admin → Insights → Agents** with a name, scopes and an
optional expiry. The token is shown once. Only its SHA-256 hash is stored.

```
Authorization: Bearer ala_agt_…
```

On preview deployments behind HTTP Basic auth, the `Authorization` header is taken by the gate. Send
the Basic credentials there and the token in `X-ALA-Agent-Token`:

```
Authorization: Basic …
X-ALA-Agent-Token: ala_agt_…
```

The responses for authentication failures are:

| Status | Meaning |
|---|---|
| 401 | Missing, invalid, expired or revoked token |
| 403 | The token lacks the scope, or the action needs an administrator |
| 429 | Over 600 requests an hour for this token |

Session (administrator) writes must be same-origin.

### Scopes

| Scope | Allows |
|---|---|
| `read` | Articles, registry, clusters, tags, briefs and proposals (read-only) |
| `plan` | Overlap checks, proposals and briefs |
| `draft` | Create and update drafts, set tags, import article files |
| `links` | Link data, recommendations, link plan, propose amendments |
| `media` | List and upload editorial images (licence and alt text required) |
| `review` | Run checks, submit for review |
| `publish` | Request publication; still subject to `agentPublish` and the checks |
| `analytics` | Editorial analytics and attribution |
| `seo` | Registry edits, architecture import, crawl input, audit, findings, conflicts, topical map, source checks |

## Envelope and pagination

Every response is JSON in this form:

```json
{ "ok": true, "data": …, "meta": { "total": 120, "limit": 50, "offset": 0 } }
{ "ok": false, "error": "This token lacks the \"seo\" scope" }
```

List endpoints accept `?limit=` (1–200, default 50) and `?offset=`.

## Endpoints

| Method and path | Scope | Purpose |
|---|---|---|
| `GET /` | read | Who am I: actor reference, name, admin flag, scopes |
| `GET /pages` | read | Registry pages. Filters: `source=static\|article\|planned`, `status`, `cluster`, `type`, `q` |
| `GET /registry` | read | Registry with the change-history count per page |
| `PATCH /registry` | seo | `{ id, ...fields }` updates registry fields (JSON fields accept arrays). History is recorded, and later imports respect the edit |
| `GET /clusters` | read | Topic clusters with entities, questions and cornerstone |
| `GET /tags` | read | Tags with usage, categories and series |
| `GET /articles` | read | Articles without bodies. Filters: `status`, `category`, `q` |
| `POST /articles` | draft | Create a draft. The body uses the article-file field names (camelCase) plus `body`. Status is limited to the draft statuses. Unknown categories, tags and series are ignored with a warning |
| `GET /articles/{id\|slug}` | read | One article with its registry record, tags and revisions |
| `PATCH /articles/{id\|slug}` | draft | Update a draft. Live, approved, scheduled or archived articles return 409 for agents |
| `PUT /articles/{id}/tags` | draft | `{ tags: [ids] }` replaces the article's tags |
| `GET\|POST /articles/{id}/checks` | review | Run the mandatory pre-publication checks (read-only) |
| `POST /articles/{id}/submit` | review | Status becomes `review`. Returns the check results |
| `POST /articles/{id}/publish` | publish | `{ at?: ISO }` publishes or schedules. Refused unless `agentPublish = allowed` and the blocking checks pass |
| `GET /articles/{id}/links` | links | Outbound and inbound links, recommendations in both directions, and amendments |
| `POST /plan/overlap` | plan | `{ title, query, relatedQueries?, intent?, cluster?, body?, excludePageId? }` runs the deterministic overlap check. Returns potential conflicts and a recommendation |
| `GET /plan/briefs` | read | Briefs, newest first (`?id=` for one) |
| `POST /plan/briefs` | plan | `{ slug, brief, articleId? }` |
| `GET /plan/proposals` | read | Proposals (`?status=open`) |
| `POST /plan/proposals` | plan | `{ title, slug?, query, intent?, cluster?, rationale? }` is recorded with its overlap report |
| `GET /links/recommendations` | links | `?status=proposed&source=&dest=` |
| `POST /links/recommendations` | links | `{ action: "recompute", source? }`, or `{ action: "accept"\|"reject", id }` (administrator only) |
| `GET /links/plan` | links | Pre-publication link plan for the whole pipeline (read-only), described below. `?sources=1..10` |
| `GET /links/amendments` | links | `?status=proposed&article=` |
| `POST /links/amendments` | links | `{ articleId, find, replace, kind?: "link"\|"text", recId?, reason? }`. `find` must occur exactly once. For a link amendment, removing the link from `replace` must give `find` |
| `GET /links/amendments/{id}` | links | One amendment |
| `POST /links/amendments/{id}` | links | `{ action: "approve"\|"apply"\|"reject", note? }` (administrator only). Applying creates a new revision |
| `GET /links/crawl` | seo | Static registry URLs a crawler should fetch |
| `POST /links/crawl` | seo | `{ pages: [{ url, links: [{ href, text, location, noncanonical }] }], observed?: { "/path": status } }` |
| `GET /media` | media | Editorial images with licence metadata |
| `POST /media` | media | Multipart upload (described below) |
| `GET /analytics` | analytics | `?days=30[&attribution=1]` |
| `GET /seo/findings` | seo | Audit findings (`?status=open&kind=&severity=`) |
| `GET /seo/conflicts` | seo | Potential conflicts (`?status=open`) |
| `POST /seo/conflicts` | seo | `{ id, status: accepted-difference\|actioned\|dismissed\|open, note }` (administrator only). Never merges or redirects anything |
| `GET /seo/map` | seo | Topical map: clusters, cornerstones, pages, link density and coverage gaps |
| `POST /seo/audit` | seo | `{ recommendations?: true, conflicts?: true }` runs the audit now (both default to true) |
| `GET /seo/sources` | seo | External source URLs cited by live articles |
| `POST /seo/sources` | seo | `{ results: [{ articleId, url, status, ok }] }` records broken-reference findings |
| `POST /import` | draft or seo | `{ kind: "article", file }` needs the draft scope. `{ kind: "architecture", data }` needs the seo scope |

### `POST /media`

The upload is `multipart/form-data` with these fields:

- `file`: JPEG, PNG or WebP, at most 2 MB, type checked by magic bytes;
- `title` and `alt`;
- `source`: `original`, `academy-screenshot`, `licensed` or `contributor`;
- `licence`;
- optionally `attribution`, `caption`, `width` and `height`.

Images are stored in R2 under `insights/<id>.<ext>`. An image without a licence or alt text is refused.

### Import rules

**Article files** use JSON front matter between `---` lines, then Markdown (see
`docs/INSIGHTS_CONTENT_FORMAT.md`).

- A new slug creates a draft. The status is kept only if it is a draft status. `published` and
  `scheduled` are ignored with a warning.
- An existing article is updated only if it is still in the pipeline and its latest revision was not made
  by a person. Live, approved and scheduled articles are skipped, and so is anything a person edited.
  The skip reason is returned.
- Exercises in the file are validated and upserted. An exercise owned by another article is refused.
- The `brief` (with `factCheck`) is stored in `ins_briefs`. A brief a person edited is not overwritten.
- Registry fields are applied with edit protection: `cluster`, `isCornerstone`, `cornerstone`,
  `primaryIntent`, `primaryQuery`, `relatedQueries`, `audience`, `entities`, `primaryTopic`, `scope` and
  `exclusions`. When `primaryTopic`, `scope` or `exclusions` are absent, they fall back to the brief's
  `primaryTopic`, `coverage` and `exclusions`.
- `cornerstone` takes a bare slug, which resolves to that article's page, or a site path starting with
  `/`, which resolves to `page:<path>` (for example `"/qualification"`). An unresolved cornerstone is
  reported as a warning and resolves on the next architecture import.

**Architecture** (`content/insights/architecture.json`, see `docs/SEMANTIC_ARCHITECTURE.md` §8) is
imported as follows:

- `version` is recorded with the import.
- `clusters`, `pages`, `tags` and `series` are imported.
- `proposals` keep their `decision`. `create` is stored as accepted, `reject` as rejected, and the
  others (`merge`, `reposition`, ...) as done. A proposal with `isCornerstone` is used as the cluster's
  cornerstone when the cluster names none, and is resolved once the article exists.
- Fields a person changed are never overwritten. See *Edit protection* in `docs/INSIGHTS.md`.

### Link plan (`GET /links/plan`)

The plan projects the link graph as if every pipeline article (draft to scheduled) were live. `meta`
contains:

- `projectedOrphans`: articles with no contextual inbound link;
- `underlinked`: articles with fewer than 3 contextual inbound links;
- `brief`: counts of writer-suggested inbound links (`inboundOpportunities` in each brief) that are
  `already linked`, `open`, or whose source is not in the registry.

`data` holds one entry per article:

- inbound and outbound counts;
- the inbound source URLs;
- the brief suggestions with their state;
- the engine's best extra inbound sources.

Nothing is written. Real recommendations and amendments are created when an article is published.

## Examples

```sh
TOKEN=ala_agt_…
curl -s -H "Authorization: Bearer $TOKEN" http://localhost:4321/api/insights/v1/

curl -s -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"title":"Keeping a legal diary","query":"legal diary","intent":"informational"}' \
  http://localhost:4321/api/insights/v1/plan/overlap

curl -s -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  --data-binary @<(jq -Rs '{kind:"article", file:.}' content/insights/articles/writing-file-notes.md) \
  http://localhost:4321/api/insights/v1/import
```

## CLI: `scripts/insights-cli.mjs`

The CLI needs Node 18+ and has no dependencies. Configure it with these environment variables:

- `ALA_AGENT_TOKEN` (required);
- `ALA_BASIC_AUTH=user:pass` for Basic-gated previews (the token is then sent in `X-ALA-Agent-Token`);
- `ALA_BASE` or `--base` (default `http://localhost:4321`).

Add `--json` for raw output.

| Command | What it does |
|---|---|
| `import [paths…]` | With no paths: architecture, then every article in `content/insights/articles` (cornerstones first), then a second architecture pass to resolve cornerstones. Paths may be files or folders |
| `crawl` | Fetches each live static registry page (redirects not followed), extracts body, nav and footer links, then checks each distinct internal destination with HEAD (GET on 405). A redirect to `/login` or `/register` counts as reachable. Posts the result to `/links/crawl` |
| `plan "<topic>" --query "<q>" [--intent i] [--cluster c] [--propose]` | Overlap check, optionally recorded as a proposal |
| `brief <id\|slug>` | Show a brief |
| `draft <file>` | Create or update a draft from an article file |
| `links <id\|slug>` | One article's links, recommendations and amendments |
| `links --plan [--sources 3]` | Pipeline link plan (projected orphans, brief suggestions, engine sources) |
| `checks <id\|slug>` | Run the pre-publication checks |
| `submit <id\|slug>` | Submit for review |
| `publish <id\|slug> [--at ISO]` | Request publication (normally refused for agents) |
| `analytics [--days 30] [--attribution]` | Editorial analytics |
| `audit` | Recompute recommendations, run the link audit and the conflict scan |
| `sources` | HEAD-check cited external sources and record broken references |
| `whoami` | Token identity and scopes |

```sh
export ALA_AGENT_TOKEN=ala_agt_…
node scripts/insights-cli.mjs import --base http://localhost:4321
node scripts/insights-cli.mjs crawl
node scripts/insights-cli.mjs audit
node scripts/insights-cli.mjs links --plan
```
