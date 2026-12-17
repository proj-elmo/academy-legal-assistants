---
{
  "slug": "how-to-prepare-a-legal-case-file",
  "title": "How to prepare and organise a legal case file",
  "dek": "A practical method for building a matter file that anyone in the team can navigate: opening checks, a folder structure that works, naming and indexing, file notes, originals and the routine that keeps it complete until closure.",
  "format": "practical-guide",
  "category": "practical-skills",
  "tags": [
    "practical-skills",
    "file-management",
    "document-management"
  ],
  "series": null,
  "status": "fact-check",
  "cluster": "practical-legal-skills",
  "isCornerstone": false,
  "cornerstone": "essential-practical-skills-for-legal-assistants",
  "primaryIntent": "informational",
  "primaryQuery": "how to prepare a case file",
  "relatedQueries": [
    "how to prepare a legal case file",
    "how to organise a case file",
    "legal file organisation",
    "matter file structure law firm",
    "case file index template",
    "how to keep a client file in a law firm"
  ],
  "audience": "Legal assistants, legal secretaries and junior paralegals in England and Wales who open, maintain or tidy matter files.",
  "entities": [
    "matter file",
    "case file",
    "matter number",
    "file note",
    "attendance note",
    "originals register",
    "document management system",
    "file index",
    "file review",
    "matter closure"
  ],
  "products": [
    "free-lesson",
    "certification"
  ],
  "modules": [
    "m08",
    "m07"
  ],
  "competencies": [
    "matters",
    "documents"
  ],
  "jurisdictions": [
    "England and Wales"
  ],
  "takeaways": [
    "A good file answers three questions fast: what has happened, what happens next, and where is the document.",
    "Use one consistent folder structure and naming convention across matters; consistency matters more than the exact scheme.",
    "File the day it arrives, note every substantive call, and log originals separately from copies.",
    "A short weekly file check catches gaps long before a hearing, completion or audit exposes them.",
    "Opening and closing a file are controlled steps with firm procedures; follow them, and ask when unsure."
  ],
  "seoTitle": "How to prepare and organise a legal case file",
  "seoDescription": "A step-by-step method for organising a legal case file in England and Wales: folder structure, naming, indexes, file notes, originals and weekly file checks.",
  "sources": [
    {
      "id": "s1",
      "title": "Managing and closing files",
      "publisher": "The Law Society",
      "url": "https://www.lawsociety.org.uk/topics/business-management/managing-and-closing-files",
      "accessed": "2026-12-17",
      "note": "Law Society good practice material on managing and closing client files."
    },
    {
      "id": "s2",
      "title": "How long should I retain my closed files in storage?",
      "publisher": "The Law Society (Practice Advice Service)",
      "url": "https://www.lawsociety.org.uk/contact-or-visit-us/helplines/practice-advice-service/q-and-as/how-long-should-i-retain-my-closed-files-in-storage",
      "accessed": "2026-12-17",
      "note": "Supports the statement that there is no single fixed retention period; firms set retention policies."
    },
    {
      "id": "s3",
      "title": "Principle (e): Storage limitation",
      "publisher": "Information Commissioner's Office",
      "url": "https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/data-protection-principles/a-guide-to-the-data-protection-principles/storage-limitation/",
      "accessed": "2026-12-17",
      "note": "Personal data must not be kept longer than needed; retention policies are recommended."
    },
    {
      "id": "s4",
      "title": "General guidance on electronic court bundles",
      "publisher": "Courts and Tribunals Judiciary",
      "url": "https://www.judiciary.uk/guidance-and-resources/general-guidance-on-electronic-court-bundles/",
      "accessed": "2026-12-17",
      "note": "Shows why a well-organised file matters when documents later have to be assembled into indexed, paginated bundles."
    }
  ],
  "exercises": [
    {
      "id": "casefile-sort-documents",
      "title": "File it in the right place",
      "spec": {
        "kind": "sort",
        "prompt": "A new batch of documents has arrived on a civil dispute matter. Sort each one into the folder where it belongs, using the folder structure in this guide.",
        "context": "Illustrative matter: a contract dispute in which the firm acts for the claimant.",
        "buckets": [
          {
            "id": "corr",
            "text": "Correspondence"
          },
          {
            "id": "notes",
            "text": "Attendance and file notes"
          },
          {
            "id": "court",
            "text": "Court documents and orders"
          },
          {
            "id": "evidence",
            "text": "Evidence and client documents"
          },
          {
            "id": "admin",
            "text": "Client care, compliance and billing"
          }
        ],
        "items": [
          {
            "id": "letter-os",
            "text": "Letter received from the other side's solicitors",
            "bucket": "corr"
          },
          {
            "id": "order",
            "text": "Sealed order giving directions to trial",
            "bucket": "court"
          },
          {
            "id": "call",
            "text": "Your note of a telephone call with the client",
            "bucket": "notes"
          },
          {
            "id": "invoices",
            "text": "Copies of the unpaid invoices the client sent in",
            "bucket": "evidence"
          },
          {
            "id": "engagement",
            "text": "Signed client care letter and terms of business",
            "bucket": "admin"
          },
          {
            "id": "claimform",
            "text": "Issued claim form",
            "bucket": "court"
          },
          {
            "id": "email-client",
            "text": "Email from the client confirming instructions",
            "bucket": "corr"
          }
        ],
        "explanation": "Correspondence holds letters and emails in and out, in date order. Court documents hold what was issued, filed or ordered. Evidence holds the underlying documents that prove the facts, such as the client's invoices. Your record of a call is a file note, not correspondence. Client care and compliance material stays separate so it can be found and checked quickly. Many firms use more folders, but the principle is the same: every document has one obvious home."
      }
    },
    {
      "id": "casefile-weekly-check",
      "title": "Put the weekly file check in order",
      "spec": {
        "kind": "sequence",
        "prompt": "Put the steps of a weekly file check into the order recommended in this guide.",
        "items": [
          {
            "id": "inbox",
            "text": "Clear anything unfiled from your inbox and desk onto the file"
          },
          {
            "id": "notes",
            "text": "Check every substantive call or meeting this week has a file note"
          },
          {
            "id": "index",
            "text": "Update the index and confirm document names follow the convention"
          },
          {
            "id": "dates",
            "text": "Compare dates in new documents with the key dates diary"
          },
          {
            "id": "report",
            "text": "Send the fee earner a short note of gaps, risks and next steps"
          }
        ],
        "explanation": "Capture first, so the check covers everything; then make sure the record is complete; then make it findable; then test it against the diary; and finally report. Reporting last means your note to the fee earner reflects the real state of the file."
      }
    }
  ],
  "related": [
    "essential-practical-skills-for-legal-assistants",
    "managing-deadlines-in-a-law-firm",
    "document-management-in-law-firms",
    "introduction-to-litigation-support"
  ],
  "brief": {
    "title": "How to prepare and organise a legal case file",
    "slug": "how-to-prepare-a-legal-case-file",
    "primaryIntent": "informational",
    "primaryTopic": "Building and maintaining a law firm matter file",
    "primaryQuery": "how to prepare a case file",
    "relatedQueries": [
      "how to prepare a legal case file",
      "how to organise a case file",
      "legal file organisation",
      "matter file structure law firm",
      "case file index template"
    ],
    "supportingQuestions": [
      "What should be in a legal case file?",
      "How should a matter file be structured?",
      "How should documents be named?",
      "What is a file note and when do I write one?",
      "How do I keep a file complete?"
    ],
    "entities": [
      "matter file",
      "file note",
      "originals register",
      "file index",
      "document management system"
    ],
    "terminology": [
      "matter number",
      "file note",
      "attendance note",
      "originals",
      "file review",
      "matter closure"
    ],
    "audience": "Legal support staff who open and maintain files",
    "knowledgeLevel": "Beginner",
    "angle": "A general, practice-area-neutral method with a litigation illustration and a sorting exercise.",
    "coverage": [
      "What a complete file contains",
      "Opening checks",
      "Folder structure",
      "Naming and indexing",
      "File notes",
      "Originals",
      "Weekly file check",
      "Closure basics"
    ],
    "exclusions": [
      "Litigation procedure and bundles in depth (introduction-to-litigation-support)",
      "DMS software features (document-management-in-law-firms)",
      "Retention periods for specific practice areas"
    ],
    "cornerstone": "/insights/essential-practical-skills-for-legal-assistants",
    "supportingArticles": [
      "managing-deadlines-in-a-law-firm",
      "legal-correspondence-and-professional-communication"
    ],
    "commercialPages": [
      "/first-day",
      "/curriculum"
    ],
    "modules": [
      "m08",
      "m07"
    ],
    "outboundLinks": [
      {
        "url": "/insights/essential-practical-skills-for-legal-assistants",
        "anchor": "the six core practical skills",
        "why": "Cornerstone"
      },
      {
        "url": "/insights/document-management-in-law-firms",
        "anchor": "how document management systems work",
        "why": "Cross-cluster"
      },
      {
        "url": "/insights/managing-deadlines-in-a-law-firm",
        "anchor": "deadline control",
        "why": "Sibling"
      },
      {
        "url": "/insights/client-confidentiality-in-legal-practice",
        "anchor": "confidentiality",
        "why": "Professional standards"
      }
    ],
    "inboundOpportunities": [
      {
        "url": "/insights/introduction-to-litigation-support",
        "anchor": "organising a case file",
        "why": "Litigation article references files"
      },
      {
        "url": "/insights/document-management-in-law-firms",
        "anchor": "a well-organised matter file",
        "why": "DMS article"
      }
    ],
    "overlapNotes": "Owns general file organisation. Litigation support article owns procedure and bundles; DMS article owns the systems."
  },
  "factCheck": [
    "Retention: confirm the Law Society Practice Advice Service still states there is no single prescribed retention period for closed files (page identified via search, not fetched).",
    "Confirm current Law Society 'Managing and closing files' page URL and that it remains current guidance."
  ]
}
---
## What a good case file does

A case file (most firms say "matter file") is the complete record of a piece of work the firm is doing for a client. It is how the firm proves what it was asked to do, what it did, what it advised and when. It is also a working tool: on any given morning, a fee earner, a covering colleague or a supervisor should be able to open the file and understand it without asking you.

A useful test is whether the file answers three questions in under a minute:

1. **What has happened?** The history is complete and in order.
2. **What happens next?** Key dates and outstanding actions are visible.
3. **Where is the document?** Anything can be found by its name or the index.

This guide sets out a practice-area-neutral method for getting there. It sits within our wider guide to [the six core practical skills for legal assistants](/insights/essential-practical-skills-for-legal-assistants). Your firm's own file procedures always come first; use this to understand the reasons behind them.

> [!NOTE] Paper or electronic, the discipline is the same
> Most firms now hold the working file in a document management system or practice management system, with a physical file only for originals and some court papers. The structure below works in either. For how the systems themselves work, see our guide to [document management in law firms](/insights/document-management-in-law-firms).

## What belongs on the file

A complete file usually contains:

| Category | Typical contents | Why it matters |
|---|---|---|
| Client care and compliance | Engagement letter, terms of business, identity and due diligence records, conflict check, risk assessment | Shows the firm was entitled and equipped to act |
| Correspondence | Letters and emails in and out, with enclosures | The communication record; often evidence in its own right |
| Attendance and file notes | Notes of calls, meetings and internal discussions | The only record of what was said and decided outside writing |
| Documents and drafts | Contracts, statements, drafts with version history | The work product |
| Court or transaction documents | Issued and filed documents, orders, completion documents | The formal steps taken |
| Evidence and client documents | Material supplied by the client or third parties | Supports the facts |
| Billing and time | Estimates, bills, disbursements | Financial record; supports costs |
| Key dates | Deadlines, review dates, limitation date (set by the fee earner) | Protects the client and the firm |

Compliance material in particular may be stored separately, or with restricted access, under firm policy. Know where yours lives.

## Opening the file properly

File opening is a controlled step. Before work begins, firms normally require a conflict check, client identification and due diligence, and an engagement letter. You may prepare these steps, but the decisions in them (whether the firm can act, what the risk level is) sit with the fee earner and the firm's compliance staff.

At opening, a legal assistant typically:

- creates the matter on the system with the correct client, matter description, fee earner and practice area;
- builds the standard folder structure;
- records known key dates as instructed by the fee earner;
- sets up the file index and, if needed, an originals register.

An accurate matter description matters more than it seems. Searches, conflict checks and reports all rely on it. "Smith dispute" helps nobody; "Smith Ltd v Jones Building Ltd: unpaid invoices claim" does.

## A folder structure that works

Use your firm's standard structure if it has one; consistency across matters is more valuable than any particular scheme. Where you are setting one up, a simple, widely understood pattern is:

```document
Matter 004512: Smith Ltd v Jones Building Ltd (illustrative)
Folder structure
---
01 Client care and compliance [1]
02 Correspondence
   02.1 Client
   02.2 Other side [2]
   02.3 Court and third parties
03 Attendance and file notes [3]
04 Drafts and working documents [4]
05 Court documents and orders
06 Evidence and client documents
07 Billing and time
08 Originals register (paper originals held in strongroom) [5]
---
1: Numbered prefixes keep folders in the same order on every matter, so colleagues know where to look.
2: Splitting correspondence by party makes it fast to answer "what did we last say to them?"
3: Keep notes together and dated so the history of oral communication can be read in sequence.
4: Drafts are kept apart from final, sent or signed versions so nobody sends a superseded draft by mistake.
5: The register records what originals exist, where they are and who has them; the originals themselves stay secure.
```

In a transaction (a property purchase or company acquisition, say), "Court documents" becomes "Transaction documents" and you may add folders for searches, enquiries or completion. The principle is unchanged: every document has one obvious home.

## Naming documents so they can be found

Names are how documents are found months later, often by someone else. A dependable convention puts the date first in year-month-day order so documents sort chronologically, then the type, then the parties or subject, then a version where relevant:

- `2026-11-04 Letter to Jones Building solicitors re disclosure`
- `2026-11-12 Attendance note call with client re witness availability`
- `2026-11-20 Witness statement J Smith DRAFT v3`

Avoid vague names such as "Letter", "Scan001" or "Final final". If your firm's document management system profiles documents with fields rather than file names, the same discipline applies to the description field.

## Indexing the file

On larger or longer-running matters, keep an index: a running list of key documents with date, description and location. An index is invaluable when a matter changes hands, when the fee earner needs to brief counsel, and when documents later have to be assembled into a court bundle, which courts expect to be indexed and paginated (see the judiciary's guidance on electronic bundles). Updating the index as you file takes seconds; reconstructing it later takes hours.

## File notes: the record of what was said

Every substantive telephone call, meeting or conversation about the matter should be recorded in a file note or attendance note, promptly and factually. A good note records who, when, how long, what was said, what was agreed and what happens next. It does not editorialise. Write it as if a judge, a regulator or a new colleague might read it, because one day someone might.

> [!TIP] The same-day rule
> Write the note the same day, ideally within the hour. Memory fades quickly, and a note made at the time is far more reliable than one reconstructed later.

Our guide to [preparing for client meetings](/insights/preparing-for-client-meetings) includes an annotated attendance note.

## Originals: handle with extra care

Original documents, such as signed deeds, wills, share certificates and some court documents, may be irreplaceable. Firms keep them in secure storage and log them in an originals register: what the document is, where it is held, and every time it is taken out or sent away. Never put an original in the general file or post it without following firm procedure. If you find an original that is not logged, tell the fee earner.

## Keeping the file complete: the weekly check

Files decay quietly. A short, regular check catches problems while they are still small.

```process
Capture | Move anything unfiled from your inbox, desktop, scanner tray or desk onto the file.
Complete | Check every substantive call or meeting this week has a file note.
Make findable | Update the index and fix names that do not follow the convention.
Test against the diary | Read new documents for dates and compare them with the key dates diary; raise anything missing with the fee earner.
Report | Send the fee earner a short note of gaps, risks and next steps.
```

{{exercise:casefile-sort-documents}}

{{exercise:casefile-weekly-check}}

## Confidentiality and access

Files contain confidential and often personal information. Keep them on firm systems only, respect access restrictions and ethical walls, and never move documents to personal storage or email. Under UK data protection law, personal data must be kept securely and not retained longer than needed; firms set retention periods in their policies. See [client confidentiality in legal practice](/insights/client-confidentiality-in-legal-practice) for the professional duty behind these rules.

## Closing the file

When a matter ends, closure is another controlled step: final bill and any client money dealt with, originals returned or stored as agreed, the client told the matter is closed, and a retention or review date set under the firm's policy. There is no single prescribed retention period for every closed file; firms decide by matter type, legal and insurance requirements. Your role is usually to work through the firm's closure checklist and flag anything outstanding.

## A worked illustration

The following scenario is hypothetical. A new legal assistant inherits a dispute file from a colleague who has left. Correspondence is filed in one undifferentiated folder; several calls have no notes; two documents are named "Scan". She spends an afternoon restructuring the file into the standard folders, renames documents to the date-first convention, builds an index, and sends the fee earner a short note: three calls apparently unrecorded (dates listed), one letter referring to a deadline she cannot find in the diary. The fee earner diarises the missing date that day. Nothing in that afternoon required legal knowledge. All of it required method.

## Going further

Case file skills connect directly to [deadline control](/insights/managing-deadlines-in-a-law-firm) and to [accurate correspondence](/insights/legal-correspondence-and-professional-communication). If you support a litigation team, our [introduction to litigation support](/insights/introduction-to-litigation-support) explains how files feed into court procedure. To practise triage and filing at a fictional firm with instant feedback, try the Academy's [free first-day lesson](/first-day); the [curriculum](/curriculum) covers matter and file management in full.

{{cta:free-lesson}}
