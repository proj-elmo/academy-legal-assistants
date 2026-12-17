# ALA Insights: content files and import

The database is the source of truth for the published library. Files under `content/insights/`
are the version-controlled starting point: the initial semantic architecture and the initial
article drafts. They are loaded through the agent API (`node scripts/insights-cli.mjs import`),
never bundled into the Worker. An import creates or updates **drafts only**. It never publishes,
and it never overwrites an article that an editor has changed since the last import.

## `content/insights/architecture.json`

```json
{
  "clusters": [
    {
      "id": "legal-assistant-careers",
      "name": "Legal assistant careers",
      "description": "…",
      "parent": null,
      "cornerstone": "/insights/how-to-become-a-legal-assistant",
      "entities": ["legal assistant", "solicitor", "law firm", "…"],
      "questions": ["How do I become a legal assistant?", "…"],
      "sort": 1
    }
  ],
  "tags": [{ "id": "legal-assistants", "name": "Legal assistants", "description": "…" }],
  "series": [{ "id": "first-year", "name": "Your first year in legal support", "description": "…" }],
  "pages": [
    {
      "url": "/qualification",
      "title": "ALA Certified Legal Assistant qualification",
      "pageType": "commercial",
      "primaryTopic": "Legal assistant certification",
      "primaryIntent": "commercial",
      "primaryQuery": "legal assistant certification",
      "relatedQueries": ["legal assistant course", "…"],
      "secondaryIntents": ["transactional"],
      "audience": "…",
      "entities": ["…"],
      "cluster": "legal-assistant-education",
      "cornerstoneOf": "legal-assistant-education",
      "purpose": "commercial",
      "products": ["certification", "complete"],
      "modules": [],
      "scope": "…",
      "exclusions": "…",
      "indexable": true
    }
  ],
  "proposals": [
    {
      "title": "…",
      "slug": "…",
      "primaryQuery": "…",
      "intent": "informational",
      "cluster": "…",
      "decision": "create|merge|reject|reposition",
      "into": "slug-or-url",
      "rationale": "…"
    }
  ]
}
```

- `pages` covers every public, indexable **non-article** page: commercial, educational, hub,
  partnership, affiliate, directory and legal pages. Article pages are created from the article
  files.
- Page ids are derived as `page:<url>`.
- `cornerstoneOf` marks the page as the cornerstone of that cluster.

## `content/insights/articles/<slug>.md`

The file has a front matter block in JSON, fenced by lines containing only `---`. The Markdown
body follows it.

```
---
{
  "slug": "how-to-become-a-legal-assistant",
  "title": "How to become a legal assistant in England and Wales",
  "dek": "One or two sentences: the standfirst shown under the headline.",
  "format": "career-guide",
  "category": "careers",
  "tags": ["legal-assistants", "career-progression"],
  "series": null,
  "status": "fact-check",
  "cluster": "legal-assistant-careers",
  "isCornerstone": true,
  "cornerstone": null,
  "primaryIntent": "informational",
  "primaryQuery": "how to become a legal assistant",
  "relatedQueries": ["how do i become a legal assistant uk"],
  "audience": "…",
  "entities": ["…"],
  "products": ["free-lesson", "certification"],
  "modules": ["m01", "m02"],
  "competencies": ["…"],
  "jurisdictions": ["England and Wales"],
  "takeaways": ["…", "…", "…"],
  "seoTitle": "≤ 65 characters",
  "seoDescription": "120–160 characters",
  "sources": [
    {
      "id": "s1",
      "title": "…",
      "publisher": "…",
      "url": "https://…",
      "accessed": "2026-12-17",
      "note": "what it supports"
    }
  ],
  "exercises": [
    {
      "id": "spot-the-confidentiality-risk",
      "title": "…",
      "spec": {
        "kind": "choice",
        "prompt": "…",
        "options": [{ "id": "a", "text": "…" }],
        "answer": "b",
        "feedback": { "a": "…" },
        "explanation": "…"
      }
    }
  ],
  "related": ["other-slug"],
  "brief": { "… InsightBrief (src/lib/server/insights-checks.ts) …": "" },
  "factCheck": ["Claims an editor must verify before publication, with the source to check"]
}
---
## First section heading

Body in Markdown. See `src/lib/server/insights-render.ts` for the supported embeds:
{{exercise:id}}, {{cta:free-lesson}}, {{newsletter}}, ```process / ```timeline / ```document / ```qa / ```chart,
> [!NOTE] / [!TIP] / [!WARNING] / [!KEY] / [!EXAMPLE] callouts.
```

### Rules for writers and agents

- **Status.** Use `"fact-check"` when claims still need an editor to verify them, and `"draft"`
  otherwise. Never use `"published"`: only an administrator publishes, after the checks.
- **Attribution.** Every article is attributed to the Academy of Legal Assistants Editorial Team.
  Do not invent people, reviewers, credentials, testimonials, statistics, salary figures, survey
  results or legal requirements.
- **Jurisdiction.** Where something is specific to England and Wales, say so.
- **Not legal advice.** Make clear the article is professional education, not legal advice.
- **ALA certification.** It is a private professional credential. It is not regulated, not
  externally accredited, and does not confer solicitor or any other protected status.
- **Links.**
  - Link contextually inside the body: to the cornerstone of the cluster, to two or more related
    articles or pages, and to relevant Academy pages (`/first-day`, `/qualification`,
    `/curriculum`, `/learning-experience`, `/membership`, `/directory`).
  - Use descriptive, natural anchors. Avoid repeating the same exact-match anchor.
  - Links to other articles use `/insights/<slug>` and must point at slugs in the agreed plan.
- **External sources.** Cite only real, authoritative sources (gov.uk, legislation.gov.uk, SRA,
  Law Society, CILEX, ICO, NCSC, the Courts and Tribunals Judiciary, ONS) with a URL you are
  confident exists. Where you are not certain of a figure or rule, describe the principle and
  add the point to `factCheck` rather than inventing a number.
- **Length.** No arbitrary word counts. Cover the intent fully and stay inside the brief's scope
  and exclusions.
