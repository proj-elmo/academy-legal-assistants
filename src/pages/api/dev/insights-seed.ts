import type { APIRoute } from "astro";
import { all, batch, first, run } from "~/lib/server/db";
import { getEnv, isProduction } from "~/lib/server/env";
import { articlePageId, captureArticleLinks, getArticle, saveArticle } from "~/lib/server/insights";

/**
 * Test aid (never in production): ALA Insights fixtures for the public e2e journey and screenshots.
 * All fixtures are clearly test data: slugs start "e2e-", exercise ids start "e2e-".
 *   ?action=seed            (default) recreate the fixtures: four published articles of different formats,
 *                           an exercise-bearing interactive article, tags, a series, curation, a draft with a
 *                           preview token and a redirect
 *   ?action=bulk            add 14 short published filler articles (for pagination)
 *   ?action=clear           remove every e2e- fixture
 *   &layout=lead-grid       homepage layout to curate (default magazine)
 */
const PREVIEW_TOKEN = "e2e-preview-token-0123456789";
const ACTOR = "dev:insights-seed";

async function clear() {
  const ids = (await all<{ id: string }>("SELECT id FROM ins_articles WHERE slug LIKE 'e2e-%'")).map((r) => r.id);
  const stmts: [string, ...unknown[]][] = [];
  for (const id of ids) {
    stmts.push(["DELETE FROM ins_article_tags WHERE article_id = ?", id], ["DELETE FROM ins_revisions WHERE article_id = ?", id], ["DELETE FROM seo_links WHERE source_page_id = ?", articlePageId(id)],
      ["DELETE FROM seo_pages WHERE id = ?", articlePageId(id)], ["DELETE FROM ins_daily WHERE article_id = ?", id], ["DELETE FROM ins_articles WHERE id = ?", id]);
  }
  stmts.push(["DELETE FROM ins_exercises WHERE id LIKE 'e2e-%'"], ["DELETE FROM ins_redirects WHERE from_slug LIKE 'e2e-%'"], ["DELETE FROM seo_clusters WHERE id = 'e2e-cluster'"],
    ["DELETE FROM ins_curation WHERE value_json LIKE '%e2e-%' OR updated_by = ?", ACTOR], ["DELETE FROM ins_series WHERE id = 'e2e-series'"], ["DELETE FROM ins_tags WHERE id LIKE 'e2e-%'"]);
  await batch(stmts);
  return ids.length;
}

async function publish(id: string, daysAgo: number) {
  const t = Date.now() - daysAgo * 86_400_000;
  await run("UPDATE ins_articles SET status = 'published', published_at = ?, substantive_update_at = NULL WHERE id = ?", t, id);
  await run("UPDATE seo_pages SET status = 'live' WHERE id = ?", articlePageId(id));
}

const NOTE = "\n\n> [!NOTE] Test fixture\n> This article is test data created for automated checks of ALA Insights. It is not published editorial content.\n";

const GUIDE = `Legal assistants keep a solicitor's work moving: they open and organise files, prepare correspondence, manage diaries and deadlines and keep clients informed. This guide sets out what the role involves in England and Wales and how people usually move into it.${NOTE}
## What a legal assistant does

Most of the work is organisation and accuracy. A typical day might include opening a new matter, filing incoming post to the right matter, drafting a standard letter for a solicitor to check, and updating a client on progress.

- Opening and maintaining matter files
- Preparing documents from precedents for a solicitor to review
- Managing diaries, key dates and limitation reminders
- Handling client calls and routing questions that need legal advice to a solicitor

## Skills that matter

Firms look for care with detail, good written English, discretion with confidential information and calm organisation under pressure. See the [interactive exercise on confidential calls](/insights/e2e-handling-a-confidential-call) for one example.

> [!KEY] Legal assistants support solicitors
> They do not give legal advice. When a client asks what they should do, the question goes to a solicitor.

## Routes into the role

People join from administrative roles, from study, or from other client-facing work. Practical training helps: try the [free lesson](/first-day) to see how the Academy teaches.

\`\`\`process
Learn the basics | How law firms are organised and who does what
Practise the core tasks | Files, letters, diaries and client calls
Get feedback | Exercises and simulations marked against a standard
Show your competence | Assessment and a private credential
\`\`\`

## Next steps

Read about [the first ninety days](/insights/e2e-what-a-file-review-looks-like) and how a file is reviewed.

{{cta:certification}}
`;

const INTERACTIVE = `A client rings while the supervising solicitor is out. They are anxious and want to know what is happening on their matter. What should a legal assistant do? Work through the exercises below.${NOTE}
## The call

The caller gives a name that matches the file, but the number is not one we hold. They ask for the date of the next hearing and whether they should accept an offer.

{{exercise:e2e-confidential-call}}

## Checking a letter before it goes

Before a letter is sent, a legal assistant checks the basics. Select the lines that contain a problem.

{{exercise:e2e-letter-check}}

## Putting the steps in order

{{exercise:e2e-file-opening}}

\`\`\`document
Matter: 0412/7 · Estate of Mr A Example
Date: 3 March
---
Dear Mrs Example [1]
Thank you for your call this morning about the estate account. [2]
As discussed, we enclose the draft estate accounts for your review.
Yours sincerely
---
1: Check the client's preferred form of address on the file.
2: Confirm what was actually discussed, from the attendance note.
\`\`\`
`;

const RESEARCH = `This fixture shows how a research report is laid out: an executive summary, the findings, a chart with a data table, the methodology and its limitations.${NOTE}
## Findings

The figures below are **illustrative test data only**. They are not survey results and must not be quoted.

\`\`\`chart
{"type":"bar","title":"Illustrative test data: tasks by share of time","unit":"%","source":"Test fixture (not real data)","series":[{"name":"Share","values":[{"label":"Correspondence","value":30},{"label":"File management","value":25},{"label":"Diary and deadlines","value":20},{"label":"Client contact","value":15},{"label":"Other","value":10}]}]}
\`\`\`

## What this means

A report would discuss its findings here, with care not to overstate them.

\`\`\`timeline
Week 1 | Questions drafted | Agreed with the editorial team
Week 3 | Collection opens | Responses gathered anonymously
Week 8 | Analysis | Aggregate reporting only
\`\`\`
`;

const INTERVIEW = `This fixture shows the interview layout. It is example text written for testing, not a real conversation.${NOTE}
\`\`\`qa
Q: What surprised you most in your first month?
A: How much of the job is about knowing where things are. A well-kept file saves everyone time.

The second surprise was how often a quick, accurate update calms a worried client.
Q: What would you tell someone starting out?
A: Write things down, check dates twice and ask before you guess.
\`\`\`
`;

async function seed(layout: string) {
  await clear();
  const t = Date.now();
  const tags = [["e2e-file-management", "File management (test)"], ["e2e-confidentiality", "Confidentiality (test)"], ["e2e-careers", "Career entry (test)"]];
  await batch([
    ...tags.map(([id, name]) => ["INSERT OR IGNORE INTO ins_tags (id, name, status, created_at, updated_at) VALUES (?, ?, 'active', ?, ?)", id, name, t, t] as [string, ...unknown[]]),
    ["INSERT OR IGNORE INTO ins_series (id, name, description, created_at) VALUES ('e2e-series', 'First year in practice (test)', 'Test series', ?)", t],
  ]);
  const mk = (slug: string, title: string, dek: string, format: string, category: string, body: string, extra: Record<string, unknown> = {}) =>
    saveArticle(null, { slug, title, dek, format, category_id: category, body_md: body, ...extra } as any, ACTOR);

  const guide = await mk("e2e-how-to-become-a-legal-assistant", "How to become a legal assistant in England and Wales", "What the role involves, the skills firms look for and the usual routes in — a practical guide for people considering legal support work.", "career-guide", "careers", GUIDE, {
    tags: ["e2e-careers", "e2e-file-management"], series_id: "e2e-series", products: ["free-lesson", "certification"],
    takeaways: ["Legal assistants support solicitors; they do not give legal advice.", "Organisation, accuracy and discretion matter more than legal knowledge on day one.", "Practical, feedback-based training is the fastest way to build confidence."],
    sources: [{ id: "s1", title: "Solicitors Regulation Authority", publisher: "SRA", url: "https://www.sra.org.uk/", accessed: "2026-12-17", note: "Test fixture source" }],
    jurisdictions: ["England and Wales"],
  });
  const interactive = await mk("e2e-handling-a-confidential-call", "Handling a confidential call when the solicitor is out", "Three short exercises on the judgement calls a legal assistant makes every week: an unexpected caller, a letter to check and a file to open.", "interactive", "practical-skills", INTERACTIVE, {
    tags: ["e2e-confidentiality"], products: ["free-lesson"], takeaways: ["Verify identity before discussing a matter.", "Questions that need legal advice go to a solicitor."],
  });
  const research = await mk("e2e-what-a-file-review-looks-like", "What a file review looks like: a research report layout", "How ALA Insights presents original research: summary, findings, data and the limits of what the data shows.", "research", "industry", RESEARCH, {
    tags: ["e2e-file-management"], series_id: "e2e-series", products: ["membership"],
    research: { summary: "This executive summary is test fixture text. A real report would state its main findings here in two or three short paragraphs.", methodology: "Test fixture: a real report would describe who was asked, how and when, and how responses were analysed.", limitations: "Test fixture: a real report would explain what the data cannot show.", press: { notes: "Test fixture press notes.", contact: "via the contact page" } },
  });
  const interview = await mk("e2e-first-month-in-practice", "My first month in legal support: an example interview", "The interview layout, shown with example text written for testing.", "interview", "professional-development", INTERVIEW, {
    tags: ["e2e-careers"], interview: { subject: "Example interviewee (test fixture)", subjectRole: "Legal assistant" }, products: ["cpd"],
  });

  await batch([
    ["INSERT OR REPLACE INTO ins_exercises (id, kind, title, spec_json, article_id, status, created_at, updated_at) VALUES (?, 'choice', ?, ?, ?, 'active', ?, ?)",
      "e2e-confidential-call", "An unexpected caller", JSON.stringify({ kind: "choice", prompt: "The caller asks for the hearing date and whether to accept the offer. What do you do first?", context: "The number is not one held on the file.", options: [{ id: "a", text: "Give the hearing date, then pass the offer question to the solicitor." }, { id: "b", text: "Verify the caller's identity using the file's security details before discussing the matter." }, { id: "c", text: "Tell them you cannot talk to them and end the call." }], answer: "b", feedback: { a: "The date is confidential until you know who you are speaking to.", b: "Right: confirm identity first, then take a message for the solicitor about the offer.", c: "Too abrupt: the caller may well be the client." }, explanation: "Confidentiality comes first, and any question about whether to accept an offer is legal advice for the solicitor." }), interactive.id, t, t],
    ["INSERT OR REPLACE INTO ins_exercises (id, kind, title, spec_json, article_id, status, created_at, updated_at) VALUES (?, 'doc-review', ?, ?, ?, 'active', ?, ?)",
      "e2e-letter-check", "Check the letter", JSON.stringify({ kind: "doc-review", prompt: "Select the lines that contain a problem.", document: { title: "Letter to client", meta: "Draft for checking", lines: [{ id: "l1", text: "Our ref: 0412/7" }, { id: "l2", text: "Dear Mr Exmaple," }, { id: "l3", text: "We write to confirm the hearing on 31 February." }, { id: "l4", text: "Please call us if you have any questions." }] }, issues: ["l2", "l3"], notes: { l2: "The client's name is misspelt.", l3: "31 February does not exist: check the date on the file." }, explanation: "Names and dates are the two most common errors in outgoing letters." }), interactive.id, t, t],
    ["INSERT OR REPLACE INTO ins_exercises (id, kind, title, spec_json, article_id, status, created_at, updated_at) VALUES (?, 'sequence', ?, ?, ?, 'active', ?, ?)",
      "e2e-file-opening", "Opening a new file", JSON.stringify({ kind: "sequence", prompt: "Put the file-opening steps in order.", items: [{ id: "s1", text: "Run the conflict check" }, { id: "s2", text: "Complete identity checks" }, { id: "s3", text: "Send the client care letter" }, { id: "s4", text: "Diarise key dates" }], explanation: "Conflicts and identity come before any work is done." }), interactive.id, t, t],
  ]);

  await publish(guide.id, 9);
  await publish(interactive.id, 6);
  await publish(research.id, 3);
  await publish(interview.id, 1);
  // Update history: one note made before publication (never shown) and one substantive update after it.
  const g = (await getArticle(guide.id))!;
  const upd = Date.now() - 2 * 86_400_000;
  await batch([
    ["INSERT INTO ins_revisions (id, article_id, revision, snapshot_json, substantive, note, actor, created_at) VALUES (?, ?, ?, '{}', 1, ?, ?, ?)", `rev_e2e_pre_${guide.id}`, guide.id, 900, "Pre-publication draft note (must not be shown)", ACTOR, (g.published_at ?? t) - 86_400_000],
    ["INSERT INTO ins_revisions (id, article_id, revision, snapshot_json, substantive, note, actor, created_at) VALUES (?, ?, ?, '{}', 1, ?, ?, ?)", `rev_e2e_upd_${guide.id}`, guide.id, 901, "Added a section on routes into the role (test fixture note).", ACTOR, upd],
    ["UPDATE ins_articles SET substantive_update_at = ? WHERE id = ?", upd, guide.id],
  ]);
  // A cluster with the guide as cornerstone, so related content shows "Start here".
  await run("INSERT OR REPLACE INTO seo_clusters (id, name, cornerstone_page_id, sort, created_at, updated_at) VALUES ('e2e-cluster', 'E2E cluster', ?, 99, ?, ?)", articlePageId(guide.id), t, t);
  await run("UPDATE seo_pages SET cluster_id = 'e2e-cluster', is_cornerstone = CASE WHEN id = ? THEN 1 ELSE 0 END, cornerstone_page_id = CASE WHEN id = ? THEN NULL ELSE ? END WHERE id IN (?, ?, ?, ?)",
    articlePageId(guide.id), articlePageId(guide.id), articlePageId(guide.id), articlePageId(guide.id), articlePageId(interactive.id), articlePageId(research.id), articlePageId(interview.id));

  // A draft with a preview token, and a retired slug that redirects to the guide.
  const draft = await mk("e2e-draft-preview", "A draft article seen through a preview link", "Drafts are visible only with the preview token and are never indexed.", "article", "academy-news", `Draft body.${NOTE}`);
  await run("UPDATE ins_articles SET status = 'draft', preview_token = ? WHERE id = ?", PREVIEW_TOKEN, draft.id);
  await run("INSERT OR REPLACE INTO ins_redirects (from_slug, to_slug, reason, approved_by, created_at) VALUES ('e2e-old-guide-slug', ?, 'test fixture', 'dev', ?)", guide.slug, t);

  await batch([
    ["INSERT OR REPLACE INTO ins_curation (slot, value_json, updated_by, updated_at) VALUES ('featured', ?, ?, ?)", JSON.stringify([guide.id, interactive.id, research.id]), ACTOR, t],
    ["INSERT OR REPLACE INTO ins_curation (slot, value_json, updated_by, updated_at) VALUES ('editors_picks', ?, ?, ?)", JSON.stringify([interview.id, interactive.id]), ACTOR, t],
    ["INSERT OR REPLACE INTO ins_curation (slot, value_json, updated_by, updated_at) VALUES ('homepage_layout', ?, ?, ?)", JSON.stringify(layout === "lead-grid" ? "lead-grid" : "magazine"), ACTOR, t],
  ]);
  for (const a of [guide, interactive, research, interview]) await captureArticleLinks((await getArticle(a.id))!);
  return { guide: guide.slug, interactive: interactive.slug, research: research.slug, interview: interview.slug, draft: draft.slug, previewToken: PREVIEW_TOKEN, redirectFrom: "e2e-old-guide-slug", exercise: "e2e-confidential-call", ids: { guide: guide.id, interactive: interactive.id } };
}

async function bulk() {
  const out: string[] = [];
  const cats = ["careers", "practical-skills", "legal-technology", "professional-development", "remote-working", "legal-workplace"];
  for (let i = 1; i <= 14; i++) {
    const slug = `e2e-library-${String(i).padStart(2, "0")}`;
    if (await first("SELECT 1 FROM ins_articles WHERE slug = ?", slug)) { out.push(slug); continue; }
    const a = await saveArticle(null, { slug, title: `Library test article ${i}: keeping a matter file in order`, dek: "A short filler article used to test library pagination.", format: "article", category_id: cats[i % cats.length], body_md: `Filler text for pagination tests.${NOTE}`, tags: i % 2 ? ["e2e-file-management"] : [] } as any, ACTOR);
    await publish(a.id, 20 + i);
    out.push(slug);
  }
  return out;
}

const handler: APIRoute = async ({ url }) => {
  if (isProduction() || getEnv().EMAIL_PROVIDER === "resend") return new Response("Not found", { status: 404 });
  const out = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
  const action = url.searchParams.get("action") ?? "seed";
  try {
    if (action === "clear") return out({ ok: true, removed: await clear() });
    if (action === "bulk") return out({ ok: true, slugs: await bulk() });
    return out({ ok: true, ...(await seed(url.searchParams.get("layout") ?? "magazine")) });
  } catch (e) {
    return out({ ok: false, error: String(e) }, 500);
  }
};
export const GET = handler;
export const POST = handler;
