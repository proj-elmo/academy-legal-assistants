# Content schema — ALA Certified Legal Assistant (ACLA)

All educational content is **structured data stored in the repository** under `content/`.
It is compiled into the Worker bundle at build time. There is **no runtime AI**: every
lesson, question, explanation, model answer and simulation outcome lives here.

Run `node scripts/validate-content.mjs` after any change. It must report zero errors.

---

## 1. Directory layout

```
content/
  course/acla/course.json                 # course metadata, module order (maintained by core team)
  course/acla/competencies.json           # the 14 competency ids (maintained by core team)
  course/acla/modules/mNN/module.json     # module metadata + sources + flashcards
  course/acla/modules/mNN/lessons/mNN-lYY.json   # one file per lesson
  course/acla/modules/mNN/questions.json  # question bank for the module
  course/acla/modules/mNN/daily.json      # daily challenge items for the module
  firms/<firm-id>.json                    # fictional firms (people, clients, matters)
  simulations/<sim-id>.json               # virtual law firm simulations
  revalidation/questions.json             # annual revalidation bank
  resources/<resource-id>.md              # downloadable professional resources
  achievements.json
```

IDs are lowercase, kebab-case, globally unique, and **never reused** once published.
Module ids: `m01` … `m20`. Lesson ids: `m07-l03`. Question ids: `m07-q041`.
Flashcard ids: `m07-f012`. Daily ids: `m07-d005`. Diagram ids: `m07-g02`.

## 2. Competencies (use these ids exactly)

| id | label |
|---|---|
| `profession` | Legal profession and firm structures |
| `terminology` | Legal terminology and concepts |
| `conduct` | Professional conduct and confidentiality |
| `communication` | Client communication and service |
| `compliance` | Onboarding, AML and compliance |
| `documents` | Document preparation and accuracy |
| `matters` | Matter and file management |
| `deadlines` | Diary and deadline management |
| `finance` | Billing and financial administration |
| `disputes` | Litigation, tribunals and dispute support |
| `transactions` | Corporate, commercial and property transactions |
| `personal` | Private client, family and personal practice areas |
| `technology` | Legal technology and software |
| `infosec` | Data protection and information security |
| `organisation` | Remote working, prioritisation and service delivery |
| `judgement` | Professional judgement and escalation |

(Sixteen ids. Every question, lesson and activity is tagged with one primary competency.)

## 3. module.json

```json
{
  "id": "m05",
  "number": 5,
  "title": "Client communication and service",
  "slug": "client-communication",
  "summary": "One or two sentences for the curriculum page (public).",
  "description": "A fuller paragraph (public).",
  "outcomes": ["By the end of this module you will be able to …", "…"],
  "competencies": ["communication", "conduct"],
  "estimatedMinutes": 150,
  "lessons": ["m05-l01", "m05-l02", "…"],
  "jurisdiction": "England and Wales",
  "reviewedOn": "2026-12-16",
  "version": "1.0.0",
  "sources": [
    { "id": "sra-code-solicitors", "title": "SRA Code of Conduct for Solicitors, RELs and RFLs",
      "publisher": "Solicitors Regulation Authority",
      "url": "https://www.sra.org.uk/solicitors/standards-regulations/code-conduct-solicitors/",
      "accessed": "2026-12-16" }
  ],
  "flashcards": [
    { "id": "m05-f001", "front": "Term or prompt", "back": "Definition or answer", "competency": "communication", "lesson": "m05-l02" }
  ]
}
```

- `sources` ids are global. Reuse the same id for the same document across modules
  (e.g. `sra-code-solicitors`, `sra-code-firms`, `sra-standards-principles`, `cpr`, `ico-uk-gdpr-guide`,
  `mlr-2017`, `gov-companies-house`, `hmlr-guidance`, `acas`, `gov-employment-tribunal`,
  `law-society-home`, `legislation-legal-services-act-2007`). Use only real URLs from
  official / authoritative bodies (gov.uk, legislation.gov.uk, justice.gov.uk, sra.org.uk,
  lawsociety.org.uk, cilex.org.uk, barstandardsboard.org.uk, legalservicesboard.org.uk,
  ico.org.uk, judiciary.uk, acas.org.uk, ncsc.gov.uk, companieshouse.gov.uk, etc.).
- `flashcards`: at least **20** per module.

## 4. Lesson files — `lessons/mNN-lYY.json`

```json
{
  "id": "m05-l02",
  "module": "m05",
  "number": 2,
  "title": "Professional email etiquette",
  "summary": "One sentence.",
  "estimatedMinutes": 22,
  "competency": "communication",
  "preview": false,
  "keyTerms": [{ "term": "Reply all", "definition": "…" }],
  "sources": ["sra-code-solicitors"],
  "blocks": [ … ]
}
```

A lesson is an ordered array of **blocks**. A substantive lesson typically has 10–20 blocks:
short explanatory text broken up with a diagram, a worked example, at least one inline
knowledge check and at least one interactive activity, ending with a summary.
Lessons should be roughly 1,000–1,800 words of reading plus interactions (≈ 18–30 minutes).

Text fields support a small Markdown subset: paragraphs, `**bold**`, `*italic*`, bulleted and
numbered lists, `### sub-headings` and links `[text](https://…)`. No raw HTML.

### Block types

```jsonc
{ "type": "text", "md": "Markdown…" }

{ "type": "callout", "variant": "note" | "practice" | "caution" | "escalate" | "variation",
  "title": "Optional", "md": "…" }
// practice  = "In practice" tip; caution = common mistake; escalate = when to escalate to a
// fee earner/supervisor; variation = "Firms differ" (explain that workflows vary between firms).

{ "type": "example", "title": "Worked example: …", "scenario": "Markdown",
  "steps": [{ "label": "Step 1", "md": "…" }], "takeaway": "Markdown" }

{ "type": "diagram", "id": "m05-g01", "kind": "flow" | "hierarchy" | "cycle" | "timeline" | "layers" | "matrix",
  "title": "…", "caption": "…",
  "nodes": [{ "id": "n1", "label": "Short label (≤ 5 words)", "detail": "1–3 sentences revealed on click",
              "parent": "only for hierarchy", "group": "only for matrix: q1|q2|q3|q4", "meta": "optional: date/stage for timeline" }],
  "axes": { "x": ["Low urgency", "High urgency"], "y": ["Low importance", "High importance"] }   // matrix only
}
// flow: nodes in order, left→right. cycle: nodes around a loop. timeline: nodes in order with meta.
// layers: nodes top→bottom as stacked bands. hierarchy: tree via `parent` (exactly one root).
// matrix: 2×2 grid; q1 = top-left, q2 = top-right, q3 = bottom-left, q4 = bottom-right.
// Every module must include at least 3 diagrams in total across its lessons.

{ "type": "check", "question": { …a question object, see §5, without `pools`… } }
// Ungraded inline knowledge check with immediate feedback. Use mcq, msq or tf.

{ "type": "activity", "activity": { …an activity object, see §6… } }

{ "type": "flashcards", "cards": ["m05-f001", "m05-f002", "…"] }   // ids from module.json

{ "type": "summary", "points": ["…", "…"] }
```

## 5. Question objects (`questions.json` is `{ "module": "m05", "questions": [ … ] }`)

```json
{
  "id": "m05-q001",
  "module": "m05",
  "lesson": "m05-l02",
  "competency": "communication",
  "difficulty": 1,
  "format": "mcq",
  "pools": ["practice"],
  "stem": "A client emails asking … What should you do first?",
  "options": [
    { "id": "a", "text": "…" }, { "id": "b", "text": "…" },
    { "id": "c", "text": "…" }, { "id": "d", "text": "…" }
  ],
  "answer": ["b"],
  "explanation": "Why b is right and why the distractors are wrong (2–4 sentences).",
  "sources": ["sra-code-solicitors"],
  "version": 1
}
```

- `difficulty`: 1 = recall/understanding, 2 = application, 3 = judgement in a realistic scenario.
- `format`:
  - `mcq` — exactly one correct option; 4 options.
  - `msq` — two or more correct options; 4–6 options; stem must say "Select all that apply."
  - `tf` — options exactly `[{"id":"t","text":"True"},{"id":"f","text":"False"}]`.
  - `order` — options listed **in the correct order**; `answer` = option ids in correct order (the engine shuffles).
  - `match` — `options` are the left items, `targets` are the right items
    (`[{ "id": "x", "text": "…" }]`); `answer` = `["a:x", "b:y", …]`.
  - `fill` — no options; `answer` = list of accepted answers (case-insensitive, trimmed). Use
    only for short unambiguous terms (e.g. an abbreviation). Stem contains `____`.
- `pools` — one of:
  - `practice` — knowledge practice, revision sessions and daily challenges;
  - `assessment` — the graded module assessment;
  - `exam` — reserved for the final certification examination.
- **Per module: at least 55 questions** — about 20 `practice`, 15 `assessment`, 20 `exam`.
  Mix: ≈ 35% difficulty 1, 40% difficulty 2, 25% difficulty 3. Majority `mcq`, with `msq`,
  `tf`, `order`, `match` and a few `fill` for variety. Exam-pool questions should be mcq/msq/tf/order/match.
- Distractors must be plausible. Avoid "all of the above"/"none of the above". Avoid trick wording.
- Scenario stems use fictional names. Never real firms, clients or individuals.

## 6. Activity objects (inline, ungraded, interactive)

Every activity: `{ "id": "m05-a03", "kind": "…", "title": "…", "instructions": "…", "competency": "…", … }`.
Optional `"timeLimitSeconds"` makes it a timed challenge. Each lesson needs ≥ 1 activity;
each module should use **at least 5 different kinds**.

```jsonc
// match — pair items
{ "kind": "match", "pairs": [{ "left": "Claimant", "right": "The party who brings a claim" }, …], "feedback": "…" }  // 4–8 pairs

// sequence — put steps in order (list them in the CORRECT order; the engine shuffles)
{ "kind": "sequence", "items": ["Run conflict check", "Verify identity", …], "feedback": "…" }

// classify — sort items into categories
{ "kind": "classify", "categories": ["Chargeable", "Non-chargeable"],
  "items": [{ "text": "Drafting a letter to the other side", "category": "Chargeable", "why": "…" }, …] }

// spot-error — click the segments that contain errors (proofreading, letters, file notes)
{ "kind": "spot-error", "document": { "heading": "Draft letter", "meta": "optional line" },
  "segments": [
    { "text": "Dear Mr Patel," },
    { "text": "Thank you for your instructions dated 31 September 2026.",
      "error": { "fix": "30 September 2026", "why": "September has 30 days." } },
    …
  ] }   // 3–6 errors among 12–25 segments

// fill-blank — choose the right word for each gap
{ "kind": "fill-blank", "text": "A claim is started when the court issues the [[1]] …",
  "blanks": [{ "id": "1", "options": ["claim form", "defence", "witness statement"], "answer": "claim form" }] }

// prioritise — rank items (model order listed CORRECTLY; engine shuffles). Scored with tolerance.
{ "kind": "prioritise", "context": "It is 9:05 on Monday…",
  "items": [{ "text": "…", "why": "Why it sits at this position" }, …] }   // 4–7 items

// branching — conversation / decision scenario
{ "kind": "branching", "start": "s1",
  "nodes": {
    "s1": { "speaker": "Caller", "text": "…", "choices": [
      { "text": "…", "next": "s2", "score": 2, "feedback": "…" },
      { "text": "…", "next": "s3", "score": 0, "feedback": "…" } ] },
    "end-good": { "text": "Outcome…", "end": true }
  } }   // scores 0–2 per choice; every path must reach an `end` node

// email-compose — build an email from component options
{ "kind": "email-compose", "brief": "Markdown describing what the email must achieve",
  "parts": [
    { "label": "Subject", "options": [{ "text": "…", "correct": true, "why": "…" }, { "text": "…", "correct": false, "why": "…" }] },
    { "label": "Opening", "options": [ … ] },
    { "label": "Key content", "multi": true, "options": [ … ] },   // multi: choose all suitable
    { "label": "Close", "options": [ … ] }
  ] }

// compare — two versions of a document; click the clauses that changed
{ "kind": "compare", "leftTitle": "Version 3 (sent to client)", "rightTitle": "Version 4 (returned)",
  "rows": [{ "left": "1. Term…", "right": "1. Term…", "changed": false },
           { "left": "2. Fee of £5,000", "right": "2. Fee of £4,500", "changed": true, "why": "Fee reduced" }] }

// decision-tree — interactive flowchart the learner walks through (yes/no style)
{ "kind": "decision-tree", "start": "q1",
  "nodes": {
    "q1": { "text": "Is the information about a client?", "options": [{ "label": "Yes", "next": "q2" }, { "label": "No", "next": "o1" }] },
    "o1": { "outcome": "…", "tone": "ok" | "caution" | "escalate" }
  },
  "scenarios": [{ "text": "Scenario to test against the tree", "expected": "o3" }] }  // optional practice scenarios
```

## 7. Daily challenge items (`daily.json` = `{ "module": "m05", "items": [ … ] }`)

```json
{ "id": "m05-d001", "competency": "communication", "title": "The urgent voicemail",
  "scenario": "Markdown — a short realistic situation (60–120 words).",
  "question": { …mcq or msq question object without `pools`/`module`/`lesson` fields… } }
```
At least **8** per module.

## 8. Writing standards

- Jurisdiction: England and Wales. UK English spelling. Use "solicitor", "fee earner", "matter".
- Teach students to **support** legal professionals. Never present the assistant as giving
  legal advice or carrying out reserved legal activities (Legal Services Act 2007). Make
  escalation to the supervising fee earner explicit wherever judgement is needed.
- Do **not** invent legal procedures, deadlines, fees, form numbers or regulatory rules. Only
  state specific rules (e.g. CPR time limits, form names) when you are confident they are
  correct and cite the source. Where practice varies between firms, say so (`variation` callout).
  Where a figure changes frequently (court fees, thresholds), say "check the current figure on
  gov.uk" rather than quoting a number.
- Software: describe **concepts and workflows** (e.g. "practice management systems such as
  Clio, LEAP or Actionstep"). Never imply vendor affiliation or reproduce vendor UI exactly.
- Fictional people, firms and clients only. Names should be diverse and realistic.
- No filler. Every block must teach something. Prefer concrete scenarios over abstraction.
- No placeholders, "TBD", "lorem", or "…" in final content.
