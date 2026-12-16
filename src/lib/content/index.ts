import type { Competency, CpdCatalogue, CpdUnit, DailyItem, Firm, Lesson, ModuleMeta, Question, Resource, Simulation, Source } from "./types";
import course from "../../../content/course/acla/course.json";
import competencyFile from "../../../content/course/acla/competencies.json";
import achievementsFile from "../../../content/achievements.json";
import cpdCatalogueFile from "../../../content/cpd/catalogue.json";

/**
 * Content registry. All educational content is compiled into the Worker bundle from the
 * `content/` directory. Module metadata is loaded eagerly (small); lessons, question banks,
 * simulations and resources are loaded lazily per file to keep cold starts fast.
 */

const moduleFiles = import.meta.glob<ModuleMeta>("../../../content/course/acla/modules/*/module.json", { eager: true, import: "default" });
const lessonFiles = import.meta.glob<Lesson>("../../../content/course/acla/modules/*/lessons/*.json", { import: "default" });
const questionFiles = import.meta.glob<{ questions: Question[] }>("../../../content/course/acla/modules/*/questions.json", { import: "default" });
const dailyFiles = import.meta.glob<{ items: DailyItem[] }>("../../../content/course/acla/modules/*/daily.json", { import: "default" });
const simFiles = import.meta.glob<Simulation>("../../../content/simulations/*.json", { import: "default" });
const firmFiles = import.meta.glob<Firm>("../../../content/firms/*.json", { eager: true, import: "default" });
const resourceFiles = import.meta.glob<string>("../../../content/resources/*.md", { query: "?raw", import: "default" });
const cpdFiles = import.meta.glob<CpdUnit>("../../../content/cpd/units/*.json", { import: "default" });
const revalFiles = import.meta.glob<{ questions: Question[] }>("../../../content/revalidation/questions.json", { import: "default" });

export const COURSE = course as {
  id: string; title: string; short: string; designation: string; summary: string; jurisdiction: string; version: string; reviewedOn: string;
  foundationModules: string[]; stages: { id: string; title: string; modules: string[] }[];
};
export const COMPETENCIES = (competencyFile as { competencies: Competency[] }).competencies;
export const competencyLabel = (id: string) => COMPETENCIES.find((c) => c.id === id)?.label ?? id;

export interface AchievementDef { id: string; title: string; description: string; category: string; tier: "bronze" | "silver" | "gold"; icon: string; rule: Record<string, any>; xp: number; secret?: boolean }
export const ACHIEVEMENTS = (achievementsFile as { achievements: AchievementDef[] }).achievements;

export const MODULES: ModuleMeta[] = Object.values(moduleFiles).sort((a, b) => a.number - b.number);
export const moduleById = (id: string) => MODULES.find((m) => m.id === id) ?? null;
export const moduleBySlug = (slug: string) => MODULES.find((m) => m.slug === slug || m.id === slug) ?? null;

export const FIRMS: Firm[] = Object.values(firmFiles);
export const firmById = (id: string) => FIRMS.find((f) => f.id === id) ?? null;

const key = (path: string) => path.split("/").pop()!.replace(/\.(json|md)$/, "");

export async function getLesson(id: string): Promise<Lesson | null> {
  const mod = id.slice(0, 3);
  const loader = lessonFiles[`../../../content/course/acla/modules/${mod}/lessons/${id}.json`];
  return loader ? loader() : null;
}

/** Lesson metadata (without blocks) in course order. */
export function lessonIds(): string[] {
  return MODULES.flatMap((m) => m.lessons);
}

let lessonIndexCache: Map<string, Omit<Lesson, "blocks"> & { blockCount: number; checkIds: string[]; activityIds: string[] }> | null = null;
export async function lessonIndex() {
  if (lessonIndexCache) return lessonIndexCache;
  const map = new Map<string, Omit<Lesson, "blocks"> & { blockCount: number; checkIds: string[]; activityIds: string[] }>();
  const all = await Promise.all(lessonIds().map((id) => getLesson(id)));
  for (const l of all) {
    if (!l) continue;
    const { blocks, ...meta } = l;
    map.set(l.id, {
      ...meta,
      blockCount: blocks.length,
      checkIds: blocks.flatMap((b) => (b.type === "check" ? [b.question.id] : [])),
      activityIds: blocks.flatMap((b) => (b.type === "activity" ? [b.activity.id] : [])),
    });
  }
  lessonIndexCache = map;
  return map;
}

const qCache = new Map<string, Question[]>();
export async function moduleQuestions(moduleId: string): Promise<Question[]> {
  if (qCache.has(moduleId)) return qCache.get(moduleId)!;
  const loader = questionFiles[`../../../content/course/acla/modules/${moduleId}/questions.json`];
  const qs = loader ? ((await loader()).questions ?? []).map((q) => ({ ...q, module: moduleId })) : [];
  qCache.set(moduleId, qs);
  return qs;
}

export async function allQuestions(): Promise<Question[]> {
  return (await Promise.all(MODULES.map((m) => moduleQuestions(m.id)))).flat();
}

let qIndex: Map<string, Question> | null = null;
/** Every gradable question, including inline lesson checks, revalidation, daily items and CPD units. */
export async function questionById(id: string): Promise<Question | null> {
  if (!qIndex) {
    const m = new Map<string, Question>();
    for (const q of await allQuestions()) m.set(q.id, q);
    for (const q of await revalidationQuestions()) m.set(q.id, q);
    for (const d of await dailyItems()) m.set(d.question.id ?? d.id, { ...d.question, id: d.question.id ?? d.id, competency: d.question.competency ?? d.competency, module: d.module });
    for (const lid of lessonIds()) {
      const l = await getLesson(lid);
      for (const b of l?.blocks ?? []) if (b.type === "check") m.set(b.question.id, { ...b.question, module: l!.module, lesson: l!.id });
    }
    // CPD units: inline checks are formative; the assessment bank is marked "assessment" so
    // markPractice refuses it and only the assessment engine can mark it.
    for (const uid of cpdUnitIds()) {
      const u = await getCpdUnit(uid);
      for (const b of u?.blocks ?? []) if (b.type === "check") m.set(b.question.id, { ...b.question, lesson: uid });
      for (const q of u?.questions ?? []) m.set(q.id, { ...q, pools: ["assessment"], lesson: uid });
    }
    qIndex = m;
  }
  return qIndex.get(id) ?? null;
}

let dailyCache: DailyItem[] | null = null;
export async function dailyItems(): Promise<DailyItem[]> {
  if (dailyCache) return dailyCache;
  const out: DailyItem[] = [];
  for (const [path, loader] of Object.entries(dailyFiles).sort()) {
    const mod = path.split("/").slice(-2)[0];
    for (const it of (await loader()).items ?? []) out.push({ ...it, module: mod, question: { ...it.question, id: it.question.id ?? it.id, competency: it.question.competency ?? it.competency } });
  }
  dailyCache = out;
  return out;
}

let revalCache: Question[] | null = null;
export async function revalidationQuestions(): Promise<Question[]> {
  if (revalCache) return revalCache;
  const loader = Object.values(revalFiles)[0];
  revalCache = loader ? (await loader()).questions ?? [] : [];
  return revalCache;
}

let simIndex: Simulation[] | null = null;
export async function simulations(): Promise<Simulation[]> {
  if (simIndex) return simIndex;
  const all = await Promise.all(Object.values(simFiles).map((l) => l()));
  simIndex = all.sort((a, b) => a.module.localeCompare(b.module) || a.difficulty - b.difficulty || a.id.localeCompare(b.id));
  return simIndex;
}
export async function simulationById(id: string) {
  return (await simulations()).find((s) => s.id === id) ?? null;
}

function parseFrontMatter(raw: string): { meta: Record<string, string>; body: string } {
  const m = raw.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) return { meta: {}, body: raw };
  const meta: Record<string, string> = {};
  for (const line of m[1].split("\n")) {
    const i = line.indexOf(":");
    if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).replace(/#.*$/, "").trim().replace(/^["']|["']$/g, "");
  }
  return { meta, body: m[2] };
}

let resCache: Resource[] | null = null;
export async function resources(): Promise<Resource[]> {
  if (resCache) return resCache;
  const out: Resource[] = [];
  for (const [path, loader] of Object.entries(resourceFiles)) {
    const { meta, body } = parseFrontMatter(await loader());
    out.push({ id: key(path), title: meta.title ?? key(path), summary: meta.summary ?? "", module: meta.module ?? "", competency: meta.competency ?? "", kind: meta.kind ?? "guide", body });
  }
  resCache = out.sort((a, b) => a.module.localeCompare(b.module) || a.title.localeCompare(b.title));
  return resCache;
}

/** Unique, de-duplicated source registry assembled from module files. */
export function sourceRegistry(): Map<string, Source> {
  const m = new Map<string, Source>();
  for (const mod of MODULES) for (const s of mod.sources ?? []) if (!m.has(s.id)) m.set(s.id, s);
  return m;
}

export function flashcardsFor(moduleId: string) {
  return moduleById(moduleId)?.flashcards ?? [];
}

export function stageOf(moduleId: string) {
  return COURSE.stages.find((s) => s.modules.includes(moduleId)) ?? null;
}

export async function contentStats() {
  const qs = await allQuestions();
  const idx = await lessonIndex();
  const sims = await simulations();
  let diagrams = 0;
  let activities = 0;
  let minutes = 0;
  for (const id of lessonIds()) {
    const l = await getLesson(id);
    if (!l) continue;
    minutes += l.estimatedMinutes;
    for (const b of l.blocks) {
      if (b.type === "diagram") diagrams++;
      if (b.type === "activity") activities++;
    }
  }
  minutes += sims.reduce((a, s) => a + s.estimatedMinutes, 0);
  return {
    modules: MODULES.length,
    lessons: idx.size,
    questions: qs.length,
    revalidationQuestions: (await revalidationQuestions()).length,
    simulations: sims.length,
    diagrams,
    activities,
    flashcards: MODULES.reduce((a, m) => a + (m.flashcards?.length ?? 0), 0),
    dailyItems: (await dailyItems()).length,
    resources: (await resources()).length,
    achievements: ACHIEVEMENTS.length,
    hours: Math.round(minutes / 60),
  };
}

/* ---------- CPD ---------- */

export const CPD_CATALOGUE = cpdCatalogueFile as CpdCatalogue;
export const cpdCategoryLabel = (id: string) => CPD_CATALOGUE.categories.find((c) => c.id === id)?.label ?? id;

/** Units that have been written (the catalogue lists the planned library). */
export function cpdUnitIds(): string[] {
  const written = new Set(Object.keys(cpdFiles).map(key));
  return CPD_CATALOGUE.units.map((u) => u.id).filter((id) => written.has(id));
}

export async function getCpdUnit(id: string): Promise<CpdUnit | null> {
  const loader = cpdFiles[`../../../content/cpd/units/${id}.json`];
  return loader ? loader() : null;
}

/** Unit metadata without blocks or questions, in catalogue order. Safe to send to the client. */
export async function cpdIndex() {
  const units = await Promise.all(cpdUnitIds().map((id) => getCpdUnit(id)));
  return units.filter((u): u is CpdUnit => !!u).map(({ blocks, questions, ...meta }) => ({ ...meta, blockCount: blocks.length, questionCount: questions.length }));
}
