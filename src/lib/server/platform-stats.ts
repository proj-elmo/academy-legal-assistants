/**
 * Published-content counts for public pages (the partnerships page in particular).
 *
 * Every figure is counted from the content registry at request time, mirroring the counting in
 * scripts/generate-docs.mjs, so a number on a public page is always what learners can actually
 * use today — never a target. Results are cached for the life of the isolate: content is compiled
 * into the Worker bundle and cannot change without a deploy.
 */
import { COMPETENCIES, FIRMS, MODULES, allQuestions, cpdUnitIds, getCpdUnit, getLesson, lessonIds, resources, revalidationQuestions, simulations } from "../content";

export interface PlatformStats {
  /** Course modules (content/course/acla/modules/mNN). */
  modules: number;
  /** Lessons listed by those modules that exist as files. */
  lessons: number;
  /** Workplace simulations, of which `certificationSimulations` are certification simulations. */
  simulations: number;
  certificationSimulations: number;
  /** Module question banks across every pool (practice, module assessment, final examination). */
  questions: number;
  /** Questions in each pool (a question can sit in more than one pool). */
  questionPools: { practice: number; assessment: number; exam: number };
  /** Diagram blocks in lessons. */
  diagrams: number;
  /** Interactive activity blocks in lessons. */
  activities: number;
  /** Professional resources (content/resources/*.md). */
  resources: number;
  /** Written CPD units (the catalogue may list planned units that are not yet written: those are not counted). */
  cpdUnits: number;
  /** Assessment questions in written CPD units. */
  cpdQuestions: number;
  revalidationQuestions: number;
  competencies: number;
  firms: number;
  /** Authoring estimates in hours: lessons plus simulations. */
  studyHours: number;
  /** Activity kinds and how many of each, most common first. */
  activityKinds: { kind: string; count: number }[];
}

let cache: PlatformStats | null = null;

export async function platformStats(): Promise<PlatformStats> {
  if (cache) return cache;
  const [questions, sims, res, reval] = await Promise.all([allQuestions(), simulations(), resources(), revalidationQuestions()]);
  let lessons = 0, diagrams = 0, activities = 0, minutes = 0;
  const kinds = new Map<string, number>();
  for (const l of await Promise.all(lessonIds().map((id) => getLesson(id)))) {
    if (!l) continue;
    lessons++;
    minutes += l.estimatedMinutes || 0;
    for (const b of l.blocks) {
      if (b.type === "diagram") diagrams++;
      if (b.type === "activity") {
        activities++;
        const k = String((b.activity as { kind?: string }).kind ?? "other");
        kinds.set(k, (kinds.get(k) ?? 0) + 1);
      }
    }
  }
  minutes += sims.reduce((a, s) => a + (s.estimatedMinutes || 0), 0);
  const units = (await Promise.all(cpdUnitIds().map((id) => getCpdUnit(id)))).filter((u) => !!u);
  cache = {
    modules: MODULES.length,
    lessons,
    simulations: sims.length,
    certificationSimulations: sims.filter((s) => s.certification).length,
    questions: questions.length,
    questionPools: {
      practice: questions.filter((q) => q.pools?.includes("practice")).length,
      assessment: questions.filter((q) => q.pools?.includes("assessment")).length,
      exam: questions.filter((q) => q.pools?.includes("exam")).length,
    },
    diagrams,
    activities,
    resources: res.length,
    cpdUnits: units.length,
    cpdQuestions: units.reduce((a, u) => a + (u!.questions?.length ?? 0), 0),
    revalidationQuestions: reval.length,
    competencies: COMPETENCIES.length,
    firms: FIRMS.length,
    studyHours: Math.round(minutes / 60),
    activityKinds: [...kinds.entries()].map(([kind, count]) => ({ kind, count })).sort((a, b) => b.count - a.count),
  };
  return cache;
}
