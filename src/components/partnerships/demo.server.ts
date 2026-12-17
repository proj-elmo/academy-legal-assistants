/**
 * Server-only data for the demonstrations on /partnerships.
 *
 * Everything here is drawn from real Academy content: the free lesson "Your First Day at a Law
 * Firm" (an inbox item, a phone call and its follow-up), a sequencing activity and a diagram from
 * free preview lessons. `publicDemo()` is what the page renders: prompts and options only, never
 * keys, scores or explanations. `markDemo()` is used by POST /api/partners/demo to mark a choice
 * deterministically and return the explanation once the visitor has committed to an answer.
 */
import { COMPETENCIES, getLesson, moduleById } from "~/lib/content";
import { scoreSequence } from "~/lib/engine/scoring";
import { hashSeed, prng, shuffle } from "~/lib/server/crypto";
import { LESSON, markDocument, markOption, verdict } from "~/lib/server/free-lesson";

const L = LESSON.exercises;
const compLabel = (id: string) => COMPETENCIES.find((c) => c.id === id)?.label ?? id;

// ------------------------------------------------------------ the judgement exercise (§14)

const INBOX_ITEM = "e4";
const CALL_FIRST = "c1";
const CALL_AFTER = "c3";

function inboxItem() {
  const m = L.inbox.items.find((i) => i.id === INBOX_ITEM);
  if (!m) throw new Error("demo inbox item missing");
  return m;
}
function callNode(id: string) {
  const n = L.call.nodes[id];
  if (!n) throw new Error(`demo call node ${id} missing`);
  return n;
}

export type DemoStepId = "inbox" | "call" | "after";
export const DEMO_STEPS: DemoStepId[] = ["inbox", "call", "after"];

/** What the browser receives: no keys, scores or feedback. */
export function publicDemo() {
  const m = inboxItem();
  const c1 = callNode(CALL_FIRST);
  const c3 = callNode(CALL_AFTER);
  return {
    firm: { name: LESSON.firm.name, short: LESSON.firm.short, domain: LESSON.firm.domain, city: LESSON.firm.city },
    steps: [
      {
        id: "inbox" as const,
        clock: "09:30",
        competency: { id: m.competency, label: compLabel(m.competency) },
        context: "You are covering the litigation team's shared inbox. Your supervisor, Joanna Pell, has asked you to work out what is urgent, what is yours and what needs someone else.",
        mail: { from: m.from, fromAddress: m.fromAddress, time: m.time, subject: m.subject, body: m.body },
        question: "What will you do with this email?",
        options: L.inbox.actions.map((a) => ({ id: a.id, text: a.label, hint: a.hint })),
      },
      {
        id: "call" as const,
        clock: "14:10",
        competency: { id: c1.competency, label: compLabel(c1.competency) },
        context: "After lunch, reception puts a call through while Daniel Reyes, the solicitor acting for Mrs Ellison, is in a meeting.",
        speaker: "Caller",
        lines: c1.lines,
        question: "What do you say?",
        options: c1.choices.map((c) => ({ id: c.id, text: c.text })),
      },
      {
        id: "after" as const,
        clock: "14:16",
        competency: { id: c3.competency, label: compLabel(c3.competency) },
        context: "The call has ended.",
        speaker: "Narrator",
        lines: c3.lines,
        question: "What do you do now?",
        options: c3.choices.map((c) => ({ id: c.id, text: c.text })),
      },
    ],
  };
}
export type PublicDemo = ReturnType<typeof publicDemo>;

export interface DemoMark { step: DemoStepId; choice: string; credit: number; verdict: "correct" | "partial" | "incorrect"; feedback: string; competency: string }

export function markDemo(step: DemoStepId, choice: string): DemoMark | null {
  if (step === "inbox") {
    const m = inboxItem();
    if (!L.inbox.actions.some((a) => a.id === choice)) return null;
    const credit = markOption(m, choice);
    return { step, choice, credit, verdict: verdict(credit), feedback: m.explain, competency: m.competency };
  }
  const n = callNode(step === "call" ? CALL_FIRST : CALL_AFTER);
  const c = n.choices.find((x) => x.id === choice);
  if (!c) return null;
  const best = Math.max(...n.choices.map((x) => x.score)) || 1;
  const credit = Math.max(0, Math.min(1, c.score / best));
  return { step, choice, credit, verdict: verdict(credit), feedback: c.feedback, competency: n.competency };
}

// ------------------------------------------------------------ sequencing (section B)

const SEQ_LESSON = "m13-l01";
const LETTERS = "abcdefghijklmnop";

async function seqActivity() {
  const l = await getLesson(SEQ_LESSON);
  if (!l?.preview) return null; // only ever free preview (practice) content
  const b = l.blocks.find((x) => x.type === "activity" && x.activity.kind === "sequence");
  if (!b || b.type !== "activity") return null;
  const a = b.activity as unknown as { id: string; title: string; instructions: string; items: string[]; feedback?: string; competency?: string };
  // Deterministic order that is never the model order. Display ids are letters; the model index is
  // recovered only on the server.
  let order = shuffle(a.items.map((_, i) => i), prng(hashSeed(`ala-partner-${a.id}`)));
  if (order.every((v, i) => v === i)) order = order.reverse();
  return { lesson: l, a, order };
}

export async function publicSequence() {
  const s = await seqActivity();
  if (!s) return null;
  const mod = moduleById(s.lesson.module);
  return {
    title: s.a.title,
    instructions: "Put these stages of a typical residential purchase with a mortgage into the order in which they normally happen. Use the arrow buttons to move a stage up or down.",
    source: `From the free preview lesson “${s.lesson.title}”${mod ? `, Module ${mod.number}: ${mod.title}` : ""}.`,
    items: s.order.map((modelIdx, pos) => ({ id: LETTERS[pos], text: s.a.items[modelIdx] })),
  };
}

export async function markSequence(ids: unknown) {
  const s = await seqActivity();
  if (!s || !Array.isArray(ids)) return null;
  const n = s.order.length;
  const pos = ids.slice(0, n + 1).map((x) => LETTERS.indexOf(String(x)));
  if (pos.length !== n || pos.some((p) => p < 0 || p >= n) || new Set(pos).size !== n) return null;
  const modelOrder = pos.map((p) => s.order[p]);
  const score = scoreSequence(modelOrder, n);
  const inPlace = modelOrder.filter((m, i) => m === i).length;
  return { score, inPlace, total: n, feedback: s.a.feedback ?? "" };
}

// ------------------------------------------------------------ document check (section B)

export function publicDocument() {
  const d = L.document;
  return {
    sheet: d.matterSheet,
    blocks: ["meta", "salutation", "heading", "p1", "p2", "p3", "p4", "p5", "signoff", "cc"]
      .map((b) => ({ block: b, segs: d.segments.filter((s) => s.block === b).map((s) => ({ id: s.id, text: s.text })) }))
      .filter((b) => b.segs.length),
    errorCount: d.errors.length,
  };
}

export function markDocumentDemo(ids: unknown) {
  const r = markDocument(ids);
  const found = L.document.errors.filter((e) => r.selected.includes(e.segment)).map((e) => ({ segment: e.segment, label: e.label, explain: e.explain }));
  return { score: r.score, hits: r.hits, wrong: r.wrong, total: L.document.errors.length, found };
}

// ------------------------------------------------------------ diagram (section B)

export async function demoDiagram() {
  const l = await getLesson("m05-l01");
  if (!l?.preview) return null;
  const b = l.blocks.find((x) => x.type === "diagram");
  return b && b.type === "diagram" ? { block: b, lesson: l } : null;
}
