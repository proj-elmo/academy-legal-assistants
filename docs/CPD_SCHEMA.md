# CPD unit schema

The Academy's CPD library is a set of self-contained units, each taking 20–40 minutes. A unit has learning objectives, substantive reading, at least one interactive graphic (a diagram block), at least one interactive exercise (an activity block), a practical scenario, inline checks, and an automatically marked assessment bank.

CPD is the Academy's **internal** professional development standard.

**Counting rule.** A unit counts once, ever: towards the certification period in which the member first passes it. A later pass of the same unit is recorded but earns no XP and does not count again. The library therefore needs new units each year (new ids, `cpd-061` onwards) so members always have enough unpassed units; a refreshed version of an old topic is a new unit, not an edit to the old one. Never describe a unit or the programme as accredited, as SRA- or CILEx-approved, or as counting towards any external body's CPD scheme. Learners **support** solicitors; units must never suggest that an assistant gives legal advice.

## Files

- `content/cpd/catalogue.json` is the planned library: 60 units, each with a fixed `id`, `category` and `title`. **Do not edit the catalogue.** A unit file's `id`, `title` and `category` must match it exactly.
- `content/cpd/units/cpd-NNN.json` holds one unit.
- Validate with `node scripts/validate-content.mjs cpd`, or check a single unit with `node scripts/validate-content.mjs cpd-007`.

## Unit object

```jsonc
{
  "id": "cpd-007",
  "category": "professional",                 // from the catalogue
  "title": "Accuracy and attention to detail: error-proofing your work",  // exactly as the catalogue
  "summary": "One or two sentences on what the unit covers and why it matters.",
  "estimatedMinutes": 30,                     // 15–60; aim for 25–35
  "competencies": ["documents", "judgement"], // ids from docs/CONTENT_SCHEMA.md §2
  "objectives": [                             // ≥3, each completing "By the end of this unit you will be able to…"
    "explain …", "apply …", "recognise …"
  ],
  "keyTerms": [{ "term": "…", "definition": "…" }],   // optional, 3–8 recommended
  "blocks": [ /* block objects — see below */ ],
  "questions": [ /* ≥12 assessment questions — see below */ ],
  "sources": [ { "id": "s1", "title": "…", "publisher": "…", "url": "https://…", "accessed": "2026-12" } ],
  "reviewedOn": "2026-12",
  "version": 1
}
```

## Blocks

Blocks use the same types as lessons (`docs/CONTENT_SCHEMA.md` §4 "Block types"), except that `flashcards` blocks are not allowed in units. Requirements:

- About **1,400–2,200 words** of reading across `text`, `callout` and `example` blocks. This is substantive, practical teaching, not filler.
- **≥1 `diagram`** block, the interactive graphic. Kinds are `flow`, `hierarchy`, `cycle`, `timeline`, `layers` and `matrix`. Every diagram `id` must be globally unique, so prefix it with the unit id (`cpd-007-d1`).
- **≥1 `activity`** block, the interactive exercise. Use the kinds in CONTENT_SCHEMA §6, and vary them across units. The activity `id` must start with the unit id (`cpd-007-a1`).
- **≥1 `example`** block: a practical, realistic workplace scenario, with `steps` and a `takeaway`.
- **≥1 `check`** block: an inline formative question whose `id` starts with the unit id (`cpd-007-c1`).
- Use `callout` variants (`note`, `practice`, `caution`, `escalate`, `variation`) where helpful. `escalate` shows when to refer a matter to a supervisor or solicitor.
- The **last block must be a `summary`** with at least three points.

## Assessment bank (`questions`)

- **≥12 questions.** Each paper draws `settings.cpd.questionCount` of them (default 8) and needs `settings.cpd.passPercent` to pass (default 75%).
- Question objects follow CONTENT_SCHEMA §5, but `pools` is not needed. Ids are `cpd-007-q01`, `cpd-007-q02` and so on.
- Use **≥3 formats** across the bank (`mcq`, `msq`, `tf`, `order`, `match`, `fill`). Most should be scenario-based ("A caller says… What should you do first?").
- Every question needs a `competency`, a `difficulty` and a clear `explanation`. Any ids in `sources` must refer to the unit's `sources`.
- Questions are marked on the server and are never sent to the browser with their answers.

## Accuracy

Follow the writing standards in CONTENT_SCHEMA §8. Do not invent statistics, case names, deadlines, form numbers or fees. Where a time limit or fee matters, state it only if an official source supports it, cite that source (gov.uk, legislation.gov.uk, sra.org.uk, lawsociety.org.uk, ico.org.uk, legalombudsman.org.uk, justice.gov.uk and similar), and say that figures change and the reader should check the current position. Use fictional firms and people only. Write in British English.
