# ALA Insights: semantic architecture

This document explains the semantic content architecture behind ALA Insights and the wider
Academy website. The machine-readable version is `content/insights/architecture.json`, loaded
through the agent API importer (see `docs/INSIGHTS_CONTENT_FORMAT.md`). Once imported, the
database (`seo_clusters`, `seo_pages`, `ins_tags`, `ins_series`, `ins_briefs`) is the source of
truth; this file and the JSON are the version-controlled starting point.

The goal is a coherent professional knowledge base in which every page owns one search intent,
every cluster has one cornerstone, and informational content leads naturally, not aggressively,
to the Academy's commercial and educational pages.

## 1. Inventory of existing public pages

Public, indexable pages were identified from `src/pages/**`, excluding the private prefixes in
`src/middleware.ts` (`PRIVATE_PREFIXES`: learner areas such as `/learn`, `/dashboard`, `/cpd`,
`/simulations`, `/revalidation`, `/exam`, `/checkout`, `/account`, `/admin`, affiliate and partner
consoles) and the sitemap filter in `astro.config.mjs` (which also excludes `/api`, `/dev`,
`/auth`, `/login`, `/certificate`, `/badge`, `/media`, `/unsubscribe`, `/first-day/results`).

Important consequences:

- **The module and lesson pages are private** (`/learn/...`). The only public curriculum page is
  `/curriculum`. Articles link to `/curriculum` and record module ids in front matter
  (`modules`) rather than linking to lessons.
- **The CPD area (`/cpd`) is private.** The public owner of CPD commercial and transactional
  intent is therefore `/membership`.
- **The certification product page is `/qualification`.** `/assessment` (exact path) is public and
  explains assessment rules; `/assessment/...` is private.
- Dynamic public pages (`/directory/<slug>`, `/verify/<id>`, `/partners/<slug>`) inherit the
  ownership of their parent listing and control their own `noindex`.

`pageType` uses the values defined in `migrations/0005_insights.sql` for `seo_pages.page_type`
(`commercial | educational | hub | directory | partnership | affiliate | legal | utility`;
`article` is reserved for Insights articles). The home page and `/about` are recorded as `hub`.

| URL | Type | Primary intent | Primary query it owns | Cluster |
| --- | --- | --- | --- | --- |
| `/` | hub | navigational | academy of legal assistants | education |
| `/about` | hub | navigational | about the academy of legal assistants | academy (cornerstone) |
| `/qualification` | commercial | commercial | legal assistant certification | education (cornerstone) |
| `/curriculum` | educational | commercial | legal assistant course syllabus | education |
| `/learning-experience` | educational | commercial | interactive legal assistant training | education |
| `/assessment` | educational | commercial | ala certified legal assistant assessment | education |
| `/first-day` | educational (free lesson) | transactional | free legal assistant lesson | education |
| `/pricing` | commercial | transactional | legal assistant certification cost | education |
| `/membership` | commercial | transactional | cpd for legal assistants | CPD |
| `/faq` | utility | navigational | ala certified legal assistant faq | education |
| `/directory` | directory | navigational | find a legal assistant | careers |
| `/verify` | utility | navigational | verify ala certificate | education |
| `/code-of-conduct` | legal | navigational | ala code of conduct | professional standards |
| `/partnerships` | partnership | commercial | legal training for organisations | education |
| `/affiliates`, `/affiliates/apply`, `/affiliates/guidelines`, `/affiliates/terms` | affiliate / legal | commercial, transactional, navigational | (brand and programme queries) | academy |
| `/register`, `/contact` | utility | transactional / navigational | (brand queries) | education / academy |
| `/privacy`, `/terms`, `/cookies`, `/refunds` | legal | navigational | (brand queries) | academy |
| `/insights` | hub | navigational | ala insights | academy |

Each entry in `pages` also records audience, entities, products, modules, scope and exclusions.
The exclusions are the important part for cannibalisation: they name the article that owns each
neighbouring informational intent.

## 2. Topic clusters and cornerstones

| Cluster | Cornerstone | Supporting content |
| --- | --- | --- |
| Legal assistant careers (`legal-assistant-careers`) | `/insights/how-to-become-a-legal-assistant` | what-does-a-legal-assistant-do, legal-assistant-qualifications, legal-assistant-without-experience, legal-assistant-interview-questions, legal-assistant-career-progression, how-to-show-practical-legal-skills-to-employers; `/directory` |
| Legal support roles compared (`legal-support-roles`, child of careers) | `/insights/legal-assistant-vs-legal-secretary-vs-paralegal` | (sub-cluster hub; grows as role-specific articles are added) |
| Education and certification (`legal-assistant-education`) | `/qualification` (commercial page) | understanding-professional-certification; `/curriculum`, `/learning-experience`, `/assessment`, `/first-day`, `/pricing`, `/verify` |
| Practical skills (`practical-legal-skills`) | `/insights/essential-practical-skills-for-legal-assistants` | case file, correspondence and professional communication, formatting and proofreading, terminology, deadlines, client meetings |
| Legal technology (`legal-technology`) | `/insights/essential-software-for-legal-assistants` | practice management, document management, AI, cybersecurity, digital collaboration |
| Professional standards (`professional-standards`) | `/insights/professional-standards-in-legal-administration` | client-confidentiality-in-legal-practice, developing-professional-judgement; `/code-of-conduct` |
| CPD (`continuing-professional-development`) | `/insights/what-is-continuing-professional-development` | development plan, competency record, commercial awareness; `/membership` |
| Remote legal support (`remote-legal-support`) | `/insights/how-to-become-a-legal-virtual-assistant` | overseas, confidential information remotely, remote teams across time zones, remote workspace |
| The legal workplace (`legal-workplace`) | `/insights/understanding-the-structure-of-a-law-firm` | solicitors and support teams, litigation support, corporate support, future of legal support roles |
| About the Academy (`academy`) | `/about` | editorial-standards; affiliate, legal and utility pages |

Decisions on cornerstones not fixed by the original plan:

- **Professional standards** had no designated cornerstone. `professional-standards-in-legal-administration`
  is the broadest article in the cluster, so it is the cornerstone. `/code-of-conduct` covers only
  the Academy's own code for credential holders and is not a general guide.
- **Legal support roles** is a sub-cluster of careers whose hub is the comparison article itself.
- **Academy** uses `/about` as its cornerstone so that `editorial-standards` has a parent.
- A future **legal support industry research** cluster is intentionally not created yet: it needs
  original or authoritative datasets first (see the salary decision below).

Each cluster's `questions` list contains realistic searcher questions. These drive coverage-gap
analysis: a question no page answers well is a candidate for a new section or article.

## 3. Taxonomy: categories, tags and series

- **Categories** (one per article) are seeded by the migration: careers, practical-skills,
  legal-technology, professional-development, remote-working, legal-workplace, industry,
  academy-news. Clusters map onto them: careers, roles and certification articles use `careers`;
  professional standards and CPD use `professional-development`.
- **Tags** are a controlled vocabulary of 39 lowercase slugs (see `tags`). Writers use only these;
  new tags are added by editors in the CMS, which detects near-duplicates.
- **Series** exist only where at least three articles form a natural reading path:
  Getting started in legal support; Practical skills essentials; Legal technology fundamentals;
  Working remotely in legal support; Professional standards in practice; Planning your
  professional development.

## 4. Search intent ownership

Rules:

1. One page owns each primary query. Other pages may mention the topic but must defer to the owner
   with a contextual link.
2. **Commercial and transactional intent belongs to commercial pages.** Articles are informational.
   - "legal assistant certification" (commercial) → `/qualification`. The article
     `understanding-professional-certification` owns "what is professional certification"
     (informational) and explains certification in general.
   - "cpd for legal assistants" (transactional) → `/membership`. The CPD cornerstone owns
     "what is cpd" (informational).
   - "free legal assistant lesson" (transactional) → `/first-day`.
   - "legal assistant certification cost" → `/pricing`.
3. Neighbouring informational intents are separated by angle:

| Owner | Owns | Does not cover (owner) |
| --- | --- | --- |
| how-to-become-a-legal-assistant | the route into the role | detailed duties (what-does…), qualification landscape (qualifications) |
| what-does-a-legal-assistant-do | duties, skills in use, a typical day | role comparisons (vs article) |
| legal-assistant-qualifications | the landscape of qualifications and routes | what certification means (understanding-professional-certification) |
| legal-assistant-without-experience | getting a first role without law-firm experience | how to evidence skills (show-skills) |
| how-to-show-practical-legal-skills-to-employers | evidencing skills in CV, letter, samples, tests | interview answers (interview-questions) |
| legal-assistant-career-progression | individual progression routes | industry change (future-of-legal-support-roles) |
| professional-standards-in-legal-administration | the standards framework as it reaches support staff | the confidentiality duty in depth; judgement method |
| client-confidentiality-in-legal-practice | the duty, privilege, everyday disclosure risks | remote controls (managing-confidential-information-remotely); threats (cybersecurity) |
| developing-professional-judgement | decision-making and escalation method | the rules themselves |
| what-is-continuing-professional-development | what CPD is and how professions approach it | buying CPD (`/membership`) |
| building-a-professional-development-plan | forward-looking goals | evidence log (competency record) |
| maintaining-a-competency-record | evidence and reflection | planning |

## 5. Merge and reposition decisions

| Proposal | Decision | Into / reason |
| --- | --- | --- |
| legal-correspondence; client-communication | merge | `legal-correspondence-and-professional-communication`: letters, emails and calls share one intent and the same principles |
| working-across-time-zones; working-in-remote-legal-teams | merge | `working-with-remote-legal-teams-across-time-zones`: time-zone working is the defining challenge of distributed legal teams |
| legal-assistant-responsibilities | merge | `what-does-a-legal-assistant-do`: semantically equivalent |
| legal-assistant-apprenticeships | merge | `legal-assistant-qualifications`: one route among several at current library size |
| legal-assistant-cv | merge | `how-to-show-practical-legal-skills-to-employers`: a CV is one vehicle for evidencing skills |
| how-to-show-practical-legal-skills-to-employers | reposition | around evidencing skills, to stay clear of without-experience and interview-questions |
| understanding-professional-certification | reposition | informational only; `/qualification` owns the commercial intent |
| legal-assistant-salary | reject (defer) | no verified, dated salary dataset; the Academy does not publish unsourced figures. Articles refer readers to National Careers Service profiles |

All planned slugs were kept as given so writers could link to them in parallel.

## 6. Linking rules

- **Supporting → cornerstone:** every supporting article links to its cluster cornerstone in the
  body, with a natural anchor.
- **Cornerstone → supporting:** each cornerstone introduces every subtopic and links to its article.
- **Sibling links:** at least two siblings where the relationship helps the reader; do not repeat
  the same exact-match anchor.
- **Cross-cluster links** where meaningful, for example:
  careers → practical skills (what the work involves); professional standards ↔ remote
  (confidentiality away from the office) ↔ technology (cybersecurity); CPD ↔ careers
  (progression); workplace ↔ careers (who does what).
- **To commercial and educational pages:**
  - career entry articles → `/first-day` (the natural first step) and, once, `/qualification`;
  - certification article → `/qualification`, `/assessment`, `/verify`;
  - CPD articles → `/membership`;
  - practical skills articles → `/curriculum` and `/learning-experience`;
  - remote articles → `/qualification` (certification pathway) and `/directory`;
  - hiring-related content → `/directory` and `/verify`.
- `{{cta:...}}` directives: at most one or two per article; prefer `free-lesson`.
- Never link to private routes (`/learn`, `/cpd`, `/simulations` …).

## 7. Maintenance

- The importer creates or updates drafts and registry entries; it never publishes.
- Before any new article: check the registry (`seo_pages`) for the primary query, run the overlap
  report (`src/lib/server/seo-overlap.ts`) and record a decision (create, expand, update, merge,
  reposition, reject) as a proposal.
- When a page is added to `src/pages`, add it to `pages` with its intent and exclusions.
- When search data becomes available, overlap is re-evaluated as evidence; until then conflicts
  are potential semantic conflicts, not confirmed cannibalisation.
- Cornerstones are reviewed whenever a supporting article is published, so they link to it.
- Review intervals per format follow `REVIEW_DAYS` in `src/lib/server/insights.ts`.

## 8. Conventions used in the files (extensions to the format doc)

- `proposals[].isCornerstone` (boolean) is an addition to the documented proposal shape, so the
  planned cornerstones are explicit before their articles exist.
- `architecture.json` has a top-level `version` (the date of the last architectural review).
- In article front matter, `cornerstone` is the cornerstone article's bare slug, or a site path
  (starting with `/`) when the cornerstone is a non-article page, e.g. `"/qualification"` for the
  education and certification cluster. Importers should resolve a leading `/` to `page:<url>` and a
  bare slug to the article's page.
- `jurisdictions` uses the label `"England and Wales"`, as in the format doc.
- Articles whose sources could not be opened in the drafting environment are marked
  `"status": "fact-check"`, with each claim to confirm listed in `factCheck`.
