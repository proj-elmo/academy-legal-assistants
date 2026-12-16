# Virtual law firm simulation schema

Simulations place the learner inside a fictional firm's workspace (inbox, calendar, tasks,
matters, documents, contacts, billing, internal chat) and set an **assignment**: an
ordered list of graded tasks. Marking is **deterministic and server-side**. Every task
publishes its marking criteria (`rubric`) and a `modelAnswer` shown after submission.

All firms, people, clients, matters and email addresses are fictional. Email domains must
end in `.example` (reserved, RFC 2606), e.g. `a.okafor@harcourtvane.example`.
Never use a real firm name. Check that names you invent are not well-known real firms.

## 1. Firm file — `content/firms/<firm-id>.json`

```json
{
  "id": "harcourt-vane",
  "name": "Harcourt Vane LLP",
  "kind": "international" | "regional" | "litigation-boutique" | "private-client" | "conveyancing" | "employment",
  "tagline": "Short descriptor",
  "description": "2–4 sentences describing the firm, size, culture and how support staff work there.",
  "offices": ["London", "Frankfurt", "Singapore"],
  "domain": "harcourtvane.example",
  "practiceAreas": ["Corporate", "Banking and finance", "Disputes"],
  "conventions": {
    "matterRef": "Format of matter numbers, e.g. CLIENT-MATTER like 10452-0007",
    "fileNaming": "e.g. YYYYMMDD – Doc type – Description – vN",
    "timeUnits": "6-minute units",
    "notes": ["Firm-specific workflow notes the learner should observe"]
  },
  "people": [
    { "id": "p-okafor", "name": "Adaeze Okafor", "role": "Partner", "team": "Corporate",
      "email": "a.okafor@harcourtvane.example", "phone": "ext. 4412", "rate": 650 }
  ],
  "clients": [
    { "id": "c-brightwater", "name": "Brightwater Analytics Ltd", "type": "company" | "individual",
      "contact": "Name of contact", "email": "…@….example", "notes": "Optional context" }
  ],
  "matters": [
    { "id": "mt-1", "ref": "10452-0007", "client": "c-brightwater", "title": "Series B investment",
      "practiceArea": "Corporate", "feeEarner": "p-okafor", "status": "open", "opened": "D-40" }
  ]
}
```
Aim for 8–14 people, 6–10 clients, 6–12 matters per firm.

## 2. Dates

Dates are **relative** to the simulation's "today", which is always a **Monday**.
Format: `"D+0 09:15"`, `"D-3"`, `"D+2 14:00"`. The engine converts them into real calendar
dates for display. So "D+2" is Wednesday, "D+4" is Friday, "D+7" is next Monday.
Never write absolute dates in simulations; write `{{date:D+2}}` inside text to render a date
("Wednesday 18 March") and `{{day:D+2}}` for the weekday name only.

## 3. Simulation file — `content/simulations/<sim-id>.json`

```jsonc
{
  "id": "sim-intl-inbox-triage",
  "title": "Monday morning: the corporate team inbox",
  "summary": "One sentence for the catalogue.",
  "firm": "harcourt-vane",
  "module": "m09",                      // the module whose pathway this sim appears in (m01–m20)
  "competencies": ["deadlines", "organisation"],   // first one is primary
  "difficulty": 1 | 2 | 3,
  "estimatedMinutes": 25,
  "certification": false,               // true = one of the mandatory certification simulations
  "you": "Your role, e.g. 'Legal assistant to the corporate team, supporting Adaeze Okafor and Tom Reyes.'",
  "briefing": "Markdown. The situation and what is expected. 80–200 words.",
  "variables": {                        // procedural variation; one value chosen per attempt
    "clientContact": ["Priya Raman", "Daniel Osei", "Helen Marsh"],
    "meetingDay": ["D+2", "D+3"]
  },
  // Use {{clientContact}} anywhere in strings. A variable must never change the correct answer.
  "workspace": {
    "emails": [
      { "id": "e1", "from": "p-okafor" /* person id, or a free-text "Name <addr@x.example>" */,
        "to": "you", "cc": [], "received": "D+0 07:52", "subject": "…",
        "body": "Markdown", "attachments": ["doc-1"], "important": false }
    ],
    "documents": [
      { "id": "doc-1", "title": "…", "folder": "Correspondence", "type": "letter" | "file-note" | "agreement" | "form" | "schedule" | "memo" | "report" | "checklist",
        "version": "v2", "modified": "D-3 16:20", "author": "p-reyes",
        "body": "Markdown" }
    ],
    "calendar": [
      { "id": "cal-1", "owner": "p-okafor", "title": "…", "start": "D+0 10:00", "end": "D+0 11:00",
        "location": "…", "notes": "…" }
    ],
    "tasks": [ { "id": "tk-1", "title": "…", "due": "D+1", "owner": "you", "matter": "mt-1", "notes": "…" } ],
    "matters": ["mt-1", "mt-3"],         // ids from the firm file that appear in the matter system
    "billing": [
      { "id": "te-1", "date": "D-1", "person": "p-reyes", "matter": "mt-1", "units": 3,
        "narrative": "…", "chargeable": true }
    ],
    "chat": [ { "from": "p-reyes", "at": "D+0 08:31", "text": "…" } ]
  },
  "tasks": [ /* graded assignment tasks — see §4; 3–6 tasks */ ],
  "debrief": "Markdown. What an experienced legal assistant would have done and why (120–250 words)."
}
```

Every simulation must have a populated workspace (at least 4 emails or documents, and at
least 3 of the other panels populated) and 3–6 tasks. Reference workspace items in task
instructions so the learner must actually read the workspace.

## 4. Task kinds

Every task has: `id`, `kind`, `title`, `instructions` (Markdown), `weight` (integer 1–5),
`rubric` (Markdown — the transparent marking criteria) and `modelAnswer` (Markdown).

```jsonc
// prioritise — rank items. List items in the MODEL order. Optional "mustBeTop": number of top
// items that must be in the top positions (any order) for full marks.
{ "kind": "prioritise", "items": [{ "id": "i1", "text": "Reply to … (e1)", "why": "…" }, …], "mustBeTop": 2 }

// select — identify all correct items (issues, missing documents, risks, errors)
{ "kind": "select", "options": [{ "id": "o1", "text": "…", "correct": true, "why": "…" }, …] }   // 5–10 options

// choose — single best response
{ "kind": "choose", "options": [{ "id": "o1", "text": "…", "correct": true, "why": "…" }, …] }   // 3–5 options, exactly 1 correct

// classify — assign each item to a category (e.g. folders, chargeable / non-chargeable)
{ "kind": "classify", "categories": ["Correspondence", "Court documents", "Evidence"],
  "items": [{ "id": "i1", "text": "…", "category": "Evidence", "why": "…" }, …] }

// sequence — put steps in order (listed in the correct order)
{ "kind": "sequence", "items": [{ "id": "s1", "text": "…" }, …] }

// proofread — click erroneous segments of a document
{ "kind": "proofread", "document": "doc-2",   // optional reference to show title
  "segments": [{ "id": "g1", "text": "…" }, { "id": "g2", "text": "…", "error": { "fix": "…", "why": "…" } }, …] }

// fields — complete a form (e.g. matter opening, diary entry, time entry) using workspace info
{ "kind": "fields", "fields": [{ "id": "f1", "label": "Client name", "options": ["…", "…", "…"], "answer": "…", "why": "…" }, …] }

// schedule — place each request into a slot; several answers may be valid
{ "kind": "schedule", "slots": [{ "id": "sl1", "label": "{{day:D+1}} 10:00–11:00" }, …],
  "items": [{ "id": "r1", "text": "Client call requested by …", "valid": ["sl1", "sl3"], "best": "sl1", "why": "…" }, …] }
// full marks for "best", 70% for another valid slot, 0 for invalid.

// reconcile — review time entries; pick the correct action for each
{ "kind": "reconcile", "actions": ["Correct as recorded", "Wrong matter", "Should be non-chargeable", "Units incorrect", "Narrative too vague"],
  "entries": [{ "id": "te-1", "answer": "Wrong matter", "why": "…" }, …] }   // entries reference workspace.billing ids

// compose — build a reply from options (same structure as the email-compose activity)
{ "kind": "compose", "to": "…", "parts": [{ "label": "Subject", "multi": false, "options": [{ "text": "…", "correct": true, "why": "…" }, …] }, …] }

// branching — a conversation or decision path (same structure as the branching activity)
{ "kind": "branching", "start": "s1", "nodes": { … } }
```

Scoring (implemented by the engine, documented to learners):
- prioritise: per item, 1 − |position error| / (n − 1), plus mustBeTop rule (top-k violation caps task at 50%).
- select: (correct picks − wrong picks) / number of correct options, floored at 0.
- choose / fields / classify / reconcile: proportion correct.
- sequence: longest correctly-ordered subsequence / n.
- proofread: (errors found − false flags × 0.5) / errors, floored at 0.
- schedule: best = 1, other valid = 0.7, invalid = 0.
- compose: per part — single: 1 if correct; multi: (correct picks − wrong picks) / correct count.
- branching: sum of choice scores / maximum achievable along the best path.
Overall simulation score = weighted mean of task scores. Pass mark default 60% (configurable).

## 5. Quality bar

Simulations must feel like real work: realistic emails with signatures, plausible matter
numbers, competing priorities, a few red herrings, and at least one judgement point
(confidentiality, escalation, a conflict, a deadline risk). They must teach. The debrief
and model answers explain the reasoning in the voice of an experienced legal assistant.
Follow the writing standards in `CONTENT_SCHEMA.md` §8.
