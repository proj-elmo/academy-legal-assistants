/**
 * Server-only sample data for the /learning-experience hero: the learner dashboard of one fictional
 * learner who has finished Modules 1 to 4 and is starting Module 5. Names of lessons, modules,
 * competencies, levels, achievements and the daily challenge come from the content registry and the
 * learning engine; the learner's figures (XP, streak, due items, mastery) are sample values, and the
 * hero's caption says so.
 */
import { ACHIEVEMENTS, MODULES, competencyLabel, dailyItems, lessonIndex } from "~/lib/content";
import { levelFor, XP } from "~/lib/server/learning";

const DONE_MODULES = 4; // Modules 1 to 4 complete, their assessments passed
const SAMPLE = {
  name: "Alex Morgan",
  xp: 1745, weekXp: 140,
  streak: 5, longest: 9, freezes: 1,
  goal: 4, activeThisWeek: 2,
  dueQuestions: 6, dueCards: 12,
  weak: { competency: "terminology", mastery: 58 },
  achievements: [["streak-3", 3], ["foundations-laid", 12], ["ten-lessons", 30], ["first-pass", 33]] as [string, number][],
};

const C = 2 * Math.PI * 34; // ring circumference, as on the dashboard
const off = (p: number) => (C * (1 - Math.max(0, Math.min(1, p)))).toFixed(1);
const fmtDay = (d: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", day: "numeric", month: "long", year: "numeric" }).format(d);

export async function sampleDashboard() {
  const idx = await lessonIndex();
  const mod = MODULES[DONE_MODULES];
  const resume = idx.get(mod?.lessons[0] ?? "");
  const next = idx.get(mod?.lessons[1] ?? "");
  if (!mod || !resume || !next) return null;
  const total = MODULES.reduce((a, m) => a + m.lessons.length, 0);
  const done = MODULES.slice(0, DONE_MODULES).reduce((a, m) => a + m.lessons.length, 0);
  const pct = (n: number) => Math.round((n / Math.max(1, total)) * 100);

  // XP before the session, after the daily challenge and after the lesson.
  const xp = [SAMPLE.xp, SAMPLE.xp + XP.daily, SAMPLE.xp + XP.daily + XP.lesson];
  const lv = xp.map(levelFor);
  const toNext = lv.map((l) => (l.next ? l.next.min - l.xp : 0));

  // The sample day is the most recent Wednesday, so the week shows two earlier study days.
  const day = new Date();
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 4) % 7));
  const dateLine = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", weekday: "long", day: "numeric", month: "long" }).format(day);
  const daysAgo = (n: number) => fmtDay(new Date(day.getTime() - n * 864e5));

  const daily = (await dailyItems()).find((d) => d.module === mod.id) ?? null;
  const weakLesson = idx.get(MODULES.find((m) => m.lessons.some((id) => idx.get(id)?.competency === SAMPLE.weak.competency))?.lessons.find((id) => idx.get(id)?.competency === SAMPLE.weak.competency) ?? "");

  return {
    name: SAMPLE.name,
    first: SAMPLE.name.split(" ")[0],
    dateLine,
    total, done: [done, done + 1], pct: [pct(done), pct(done + 1)],
    assessments: { passed: DONE_MODULES, of: MODULES.length },
    module: { number: mod.number, title: mod.title, left: [mod.lessons.length, mod.lessons.length - 1] },
    resume: { title: resume.title, minutes: resume.estimatedMinutes },
    next: { title: next.title, minutes: next.estimatedMinutes },
    xp, weekXp: [SAMPLE.weekXp, SAMPLE.weekXp + XP.daily, SAMPLE.weekXp + XP.daily + XP.lesson], toNext,
    level: { id: lv[2].id, title: lv[2].title, next: lv[2].next?.title ?? null },
    xpDaily: XP.daily, xpLesson: XP.lesson,
    ring: { c: C.toFixed(1), level: lv.map((l) => off(l.progress)), goal: [off(SAMPLE.activeThisWeek / SAMPLE.goal), off((SAMPLE.activeThisWeek + 1) / SAMPLE.goal)] },
    levelPct: lv.map((l) => Math.round(l.progress * 100)),
    streak: [SAMPLE.streak, SAMPLE.streak + 1], longest: SAMPLE.longest, freezes: SAMPLE.freezes,
    goal: SAMPLE.goal, active: [SAMPLE.activeThisWeek, SAMPLE.activeThisWeek + 1],
    daily: daily ? { title: daily.title, competency: competencyLabel(daily.competency) } : null,
    due: { questions: SAMPLE.dueQuestions, cards: SAMPLE.dueCards },
    weak: { label: competencyLabel(SAMPLE.weak.competency), mastery: SAMPLE.weak.mastery, lesson: weakLesson?.title ?? null },
    achievements: SAMPLE.achievements
      .map(([id, ago]) => ({ def: ACHIEVEMENTS.find((a) => a.id === id), on: daysAgo(ago) }))
      .filter((a): a is { def: NonNullable<typeof a.def>; on: string } => !!a.def),
  };
}
export type SampleDashboard = NonNullable<Awaited<ReturnType<typeof sampleDashboard>>>;
