/**
 * Server-only data for /learning-experience: one real free preview lesson, broken into the parts a
 * learner works through, and the revision schedule produced by the platform's own SRS engine.
 *
 * Only free preview (practice) content is used. The knowledge check shown in the hero animation is a
 * lesson check from a preview lesson, not a question from any assessment or examination pool.
 */
import { COMPETENCIES, getLesson, moduleById } from "~/lib/content";
import type { Block } from "~/lib/content/types";
import { srsNext, type SrsState } from "~/lib/engine/srs";

const SAMPLE_LESSON = "m05-l01";

const CALLOUT: Record<string, string> = { note: "Note", practice: "Good practice", caution: "Caution", escalate: "Escalate", variation: "Firms differ" };
const ACTIVITY: Record<string, string> = {
  match: "Matching", sequence: "Sequencing", prioritise: "Prioritising", classify: "Classifying", "spot-error": "Spotting errors",
  compare: "Comparing drafts", "fill-blank": "Completing text", branching: "Branching scenario", "email-compose": "Composing an email", "decision-tree": "Decision tree",
};
const plain = (s: string) => s.replace(/\*\*|__|[*_`>#]/g, "").replace(/\s+/g, " ").trim();
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 2).replace(/\s+\S*$/, "") + "…" : s);

export interface LessonPart { kind: string; label: string; title: string }

function partOf(b: Block, i: number): LessonPart {
  switch (b.type) {
    case "text": {
      const h = b.md.match(/^###\s+(.+)$/m)?.[1];
      return { kind: "text", label: i === 0 ? "Introduction" : "Explanation", title: h ? plain(h) : clip(plain(b.md), 70) };
    }
    case "diagram": return { kind: "diagram", label: "Diagram", title: b.title };
    case "callout": {
      const label = CALLOUT[b.variant] ?? b.variant;
      const same = (b.title ?? "").toLowerCase() === label.toLowerCase();
      return { kind: "callout", label: same ? "Callout" : `Callout · ${label}`, title: b.title ?? label };
    }
    case "example": return { kind: "example", label: "Worked example", title: cap(b.title.replace(/^Worked example:\s*/i, "")) };
    case "check": return { kind: "check", label: "Knowledge check", title: clip(plain(b.question.stem), 70) };
    case "activity": return { kind: "activity", label: `Practice activity · ${ACTIVITY[b.activity.kind] ?? b.activity.kind}`, title: b.activity.title };
    case "flashcards": return { kind: "flashcards", label: "Flashcards", title: `${b.cards.length} key terms added to your revision` };
    case "summary": return { kind: "summary", label: "Summary", title: `${b.points.length} points to take away` };
  }
}

export async function sampleLesson() {
  const l = await getLesson(SAMPLE_LESSON);
  if (!l?.preview) return null; // only ever free preview content
  const mod = moduleById(l.module);
  const parts = l.blocks.map(partOf);
  const blocks = l.blocks;
  const find = <T extends Block["type"]>(t: T, pred?: (b: Extract<Block, { type: T }>) => boolean) =>
    blocks.find((b): b is Extract<Block, { type: T }> => b.type === t && (!pred || pred(b as Extract<Block, { type: T }>)));
  const diagram = find("diagram");
  const check = find("check");
  const caution = find("callout", (b) => b.variant === "caution") ?? find("callout");
  const cards = find("flashcards");
  const card = mod?.flashcards?.find((f) => cards?.cards.includes(f.id) && f.front.length < 40);
  const comp = COMPETENCIES.find((c) => c.id === l.competency);
  if (!diagram || !check || !caution || !cards || !card) return null;
  const q = check.question as { stem: string; options: { id: string; text: string }[]; answer: string[]; explanation?: string };
  return {
    id: l.id,
    title: l.title,
    minutes: l.estimatedMinutes,
    module: mod ? { number: mod.number, title: mod.title } : null,
    competency: comp?.label ?? l.competency,
    parts,
    diagram: { title: diagram.title, nodes: diagram.nodes.slice(0, 6).map((n) => n.label) },
    caution: { title: caution.title ?? "", text: clip(plain(caution.md), 150) },
    check: { stem: plain(q.stem), options: q.options.map((o) => ({ text: plain(o.text), picked: q.answer.includes(o.id) })), explanation: clip(plain(q.explanation ?? ""), 230) },
    card: { front: card.front, back: card.back },
    cardCount: cards.cards.length,
  };
}
export type SampleLesson = NonNullable<Awaited<ReturnType<typeof sampleLesson>>>;

/**
 * When a question answered wrongly comes back, if it is then answered correctly at each review.
 * Produced by the platform's SRS engine with the grades it records (wrong = 0, correct = 2).
 */
export function revisionSchedule(reviews = 5) {
  let s: SrsState = srsNext(null, 0);
  let day = 0;
  const out = [{ day: 0, interval: 0 }];
  for (let i = 0; i < reviews; i++) {
    day += s.interval;
    out.push({ day, interval: s.interval });
    s = srsNext(s, 2);
  }
  return out;
}
