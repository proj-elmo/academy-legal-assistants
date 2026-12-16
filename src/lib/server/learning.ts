import { srsNext } from "../engine/srs";
import { activeSimulations } from "./overrides";
import { all, batch, first, run } from "./db";
import { addDaysToDay, dayDiff, londonDay, weekStart } from "./time";
import { hashSeed, prng, shuffle } from "./crypto";
import {
  ACHIEVEMENTS, COMPETENCIES, COURSE, CPD_CATALOGUE, MODULES, dailyItems, firmById, lessonIndex, moduleById, moduleQuestions, simulations,
  type AchievementDef,
} from "../content";
import type { Question } from "../content/types";
import { getMemberStatus } from "./status";
import { getSettings } from "./settings";

// ============================================================ XP and levels

export const XP = {
  lesson: 20, checkCorrect: 5, activity: 10, activityMastered: 5, simulation: 40, simulationBonus: 30, moduleAssessment: 100,
  daily: 15, dailyCorrect: 10, revision: 25, flashcardSession: 10, examPass: 300, revalidation: 100,
};

export const LEVELS = [
  { id: 1, title: "Foundation Learner", min: 0 },
  { id: 2, title: "Legal Support Trainee", min: 600 },
  { id: 3, title: "Legal Administration Practitioner", min: 1800 },
  { id: 4, title: "Advanced Practitioner", min: 3800 },
  { id: 5, title: "Certification Candidate", min: 6500 },
];

export function levelFor(xp: number) {
  let lvl = LEVELS[0];
  for (const l of LEVELS) if (xp >= l.min) lvl = l;
  const next = LEVELS.find((l) => l.min > xp) ?? null;
  const progress = next ? (xp - lvl.min) / (next.min - lvl.min) : 1;
  return { ...lvl, next, progress, xp };
}

/**
 * Award XP once per (source type, source id). The UNIQUE constraint makes duplicate
 * awards impossible, so revisiting content cannot farm XP. Returns the amount awarded.
 */
export async function awardXp(userId: string, sourceType: string, sourceId: string, amount: number): Promise<number> {
  if (amount <= 0) {
    await touchDay(userId, 0);
    return 0;
  }
  const r = await run("INSERT OR IGNORE INTO xp_events (user_id, source_type, source_id, amount, created_at) VALUES (?, ?, ?, ?, ?)", userId, sourceType, sourceId, amount, Date.now());
  const awarded = r.meta.changes ? amount : 0;
  await touchDay(userId, awarded);
  return awarded;
}

export async function totalXp(userId: string): Promise<number> {
  return (await first<{ x: number }>("SELECT COALESCE(SUM(amount), 0) AS x FROM xp_events WHERE user_id = ?", userId))?.x ?? 0;
}

// ============================================================ streaks

/** Records learning activity for today and applies streak recovery (freezes) for a single missed day. */
export async function touchDay(userId: string, xp: number) {
  const today = londonDay();
  const existing = await first<{ day: string }>("SELECT day FROM activity_days WHERE user_id = ? AND day = ?", userId, today);
  if (!existing) {
    const yesterday = addDaysToDay(today, -1);
    const dayBefore = addDaysToDay(today, -2);
    const [y, db, u] = await Promise.all([
      first("SELECT day FROM activity_days WHERE user_id = ? AND day = ?", userId, yesterday),
      first("SELECT day FROM activity_days WHERE user_id = ? AND day = ?", userId, dayBefore),
      first<{ streak_freezes: number }>("SELECT streak_freezes FROM users WHERE id = ?", userId),
    ]);
    if (!y && db && (u?.streak_freezes ?? 0) > 0) {
      await batch([
        ["INSERT OR IGNORE INTO activity_days (user_id, day, xp, actions, frozen) VALUES (?, ?, 0, 0, 1)", userId, yesterday],
        ["UPDATE users SET streak_freezes = streak_freezes - 1 WHERE id = ? AND streak_freezes > 0", userId],
      ]);
    }
  }
  await run(
    "INSERT INTO activity_days (user_id, day, xp, actions) VALUES (?, ?, ?, 1) ON CONFLICT(user_id, day) DO UPDATE SET xp = xp + excluded.xp, actions = actions + 1, frozen = 0",
    userId, today, xp,
  );
  if (!existing) {
    // Earn a streak freeze for every 7 consecutive days (maximum 2 held).
    const s = await streakInfo(userId);
    if (s.current > 0 && s.current % 7 === 0) await run("UPDATE users SET streak_freezes = MIN(2, streak_freezes + 1) WHERE id = ?", userId);
  }
}

export async function streakInfo(userId: string) {
  const rows = await all<{ day: string; xp: number; frozen: number }>("SELECT day, xp, frozen FROM activity_days WHERE user_id = ? AND day >= ? ORDER BY day DESC", userId, addDaysToDay(londonDay(), -400));
  const days = new Set(rows.map((r) => r.day));
  const today = londonDay();
  let cur = days.has(today) ? today : addDaysToDay(today, -1);
  let current = 0;
  while (days.has(cur)) {
    current++;
    cur = addDaysToDay(cur, -1);
  }
  // Longest streak in the window.
  const asc = [...days].sort();
  let longest = 0, run_ = 0, prev = "";
  for (const d of asc) {
    run_ = prev && dayDiff(d, prev) === 1 ? run_ + 1 : 1;
    longest = Math.max(longest, run_);
    prev = d;
  }
  const ws = weekStart(today);
  const activeThisWeek = rows.filter((r) => r.day >= ws && !r.frozen).length;
  return { current, longest, today: days.has(today), activeThisWeek, days: rows };
}

export async function weeklyGoalsMet(userId: string, goal: number): Promise<number> {
  const rows = await all<{ day: string }>("SELECT day FROM activity_days WHERE user_id = ? AND frozen = 0", userId);
  const weeks = new Map<string, number>();
  for (const r of rows) weeks.set(weekStart(r.day), (weeks.get(weekStart(r.day)) ?? 0) + 1);
  return [...weeks.values()].filter((n) => n >= goal).length;
}

// ============================================================ spaced repetition (SM-2 variant)

export async function updateSrs(userId: string, itemId: string, kind: "question" | "flashcard", correct: boolean, grade?: 0 | 1 | 2 | 3) {
  const t = Date.now();
  const cur = await first<{ ease: number; interval_days: number; reps: number; lapses: number }>("SELECT ease, interval_days, reps, lapses FROM srs_items WHERE user_id = ? AND item_id = ?", userId, itemId);
  const g = grade ?? (correct ? 2 : 0); // 0 again, 1 hard, 2 good, 3 easy
  const { ease, interval, reps, lapses } = srsNext(cur ? { ease: cur.ease, interval: cur.interval_days, reps: cur.reps, lapses: cur.lapses } : null, g);
  await run(
    `INSERT INTO srs_items (user_id, item_id, kind, ease, interval_days, reps, lapses, due_at, last_result, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, item_id) DO UPDATE SET ease = excluded.ease, interval_days = excluded.interval_days, reps = excluded.reps, lapses = excluded.lapses, due_at = excluded.due_at, last_result = excluded.last_result, updated_at = excluded.updated_at`,
    userId, itemId, kind, ease, interval, reps, lapses, t + interval * 86_400_000, g > 0 ? 1 : 0, t,
  );
}

export async function recordAttempt(userId: string, q: Question, correct: boolean, context: string) {
  await run(
    "INSERT INTO question_attempts (user_id, question_id, module_id, competency, difficulty, correct, context, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    userId, q.id, q.module ?? null, q.competency, q.difficulty ?? 1, correct ? 1 : 0, context, Date.now(),
  );
  // Exam, revalidation and CPD assessment questions are never resurfaced (they must stay unseen); everything else joins spaced repetition.
  if (!["exam", "revalidation", "assessment", "cpd"].includes(context)) await updateSrs(userId, q.id, "question", correct);
}

// ============================================================ mastery (deterministic competency model)

export interface Mastery { id: string; label: string; short: string; group: string; mastery: number | null; evidence: number; trend: number; weakQuestions: number }

/**
 * Mastery per competency: recency-weighted accuracy across all question attempts
 * (weight 0.9^n for the n-th most recent attempt, × difficulty 1/1.2/1.45), blended with
 * activity and simulation evidence, and a Bayesian prior of 50% worth one attempt so a
 * single answer cannot produce 0% or 100%. `null` means not yet assessed.
 */
export async function masteryMap(userId: string): Promise<Mastery[]> {
  const attempts = await all<{ question_id: string; competency: string; difficulty: number; correct: number; created_at: number }>(
    "SELECT question_id, competency, difficulty, correct, created_at FROM question_attempts WHERE user_id = ? ORDER BY created_at DESC LIMIT 4000",
    userId,
  );
  const acts = await all<{ competency: string; best_score: number }>("SELECT competency, best_score FROM activity_results WHERE user_id = ? AND competency IS NOT NULL", userId);
  const sims = await all<{ sim_id: string; score: number }>("SELECT sim_id, MAX(score) AS score FROM sim_attempts WHERE user_id = ? AND status = 'submitted' GROUP BY sim_id", userId);
  const simDefs = await simulations();
  const acc = new Map<string, { w: number; c: number; n: number; recent: number[]; wrongQs: Set<string>; rightQs: Set<string> }>();
  const get = (k: string) => {
    if (!acc.has(k)) acc.set(k, { w: 0, c: 0, n: 0, recent: [], wrongQs: new Set(), rightQs: new Set() });
    return acc.get(k)!;
  };
  const dw = [1, 1, 1.2, 1.45];
  for (const a of attempts) {
    const e = get(a.competency);
    const w = Math.pow(0.9, e.n) * (dw[a.difficulty] ?? 1);
    e.w += w;
    e.c += w * a.correct;
    if (e.n < 10) e.recent.push(a.correct);
    e.n++;
    if (a.correct) e.rightQs.add(a.question_id);
    else if (!e.rightQs.has(a.question_id)) e.wrongQs.add(a.question_id);
  }
  for (const a of acts) {
    const e = get(a.competency);
    e.w += 0.6;
    e.c += 0.6 * a.best_score;
  }
  for (const s of sims) {
    const def = simDefs.find((d) => d.id === s.sim_id);
    def?.competencies.forEach((c, i) => {
      const e = get(c);
      const w = i === 0 ? 2 : 1;
      e.w += w;
      e.c += w * (s.score ?? 0);
    });
  }
  return COMPETENCIES.map((c) => {
    const e = acc.get(c.id);
    if (!e || e.w === 0) return { ...c, mastery: null, evidence: 0, trend: 0, weakQuestions: 0 };
    const m = (e.c + 0.5) / (e.w + 1);
    const half = Math.floor(e.recent.length / 2);
    const trend = half ? e.recent.slice(0, half).reduce((a, b) => a + b, 0) / half - e.recent.slice(half).reduce((a, b) => a + b, 0) / (e.recent.length - half) : 0;
    return { ...c, mastery: Math.round(m * 100), evidence: e.n, trend, weakQuestions: e.wrongQs.size };
  });
}

// ============================================================ path, locks and progress

export type LessonState = "completed" | "current" | "available" | "locked";

export interface PathModule {
  id: string; number: number; title: string; slug: string; summary: string; stage: string; unlocked: boolean;
  lessons: { id: string; title: string; minutes: number; state: LessonState; preview: boolean }[];
  completedLessons: number; assessment: { unlocked: boolean; passed: boolean; best: number | null; attempts: number };
  sims: { id: string; title: string; certification: boolean; best: number | null; passed: boolean; unlocked: boolean; difficulty: number; minutes: number }[];
}

export async function pathState(userId: string | null, enrolled: boolean) {
  const idx = await lessonIndex();
  const settings = await getSettings();
  const progress = userId ? await all<{ lesson_id: string; status: string; updated_at: number }>("SELECT lesson_id, status, updated_at FROM lesson_progress WHERE user_id = ?", userId) : [];
  const done = new Set(progress.filter((p) => p.status === "completed").map((p) => p.lesson_id));
  const started = new Set(progress.map((p) => p.lesson_id));
  const assess = userId
    ? await all<{ ref: string; best: number; passed: number; n: number }>(
        "SELECT ref, MAX(score) AS best, MAX(passed) AS passed, COUNT(*) AS n FROM assessments WHERE user_id = ? AND kind = 'module' AND status = 'submitted' GROUP BY ref",
        userId,
      )
    : [];
  const simBest = userId ? await all<{ sim_id: string; best: number }>("SELECT sim_id, MAX(score) AS best FROM sim_attempts WHERE user_id = ? AND status = 'submitted' GROUP BY sim_id", userId) : [];
  const sims = await activeSimulations();
  const foundationsDone = COURSE.foundationModules.every((m) => moduleById(m)?.lessons.every((l) => done.has(l)));
  const allAssessmentsPassed = MODULES.every((m) => assess.find((a) => a.ref === m.id)?.passed);

  let currentAssigned = false;
  const modules: PathModule[] = MODULES.map((m) => {
    const stage = COURSE.stages.find((s) => s.modules.includes(m.id))?.title ?? "";
    const isFoundation = COURSE.foundationModules.includes(m.id);
    const prevFoundation = COURSE.foundationModules.slice(0, COURSE.foundationModules.indexOf(m.id));
    const unlocked = enrolled && (isFoundation ? prevFoundation.every((pm) => moduleById(pm)?.lessons.every((l) => done.has(l))) : foundationsDone);
    let prevDone = true;
    const lessons = m.lessons.map((lid) => {
      const meta = idx.get(lid);
      let state: LessonState;
      if (done.has(lid)) state = "completed";
      else if (unlocked && (prevDone || started.has(lid))) state = "available";
      else state = "locked";
      if (state === "available" && !currentAssigned) {
        state = "current";
        currentAssigned = true;
      }
      prevDone = done.has(lid);
      return { id: lid, title: meta?.title ?? lid, minutes: meta?.estimatedMinutes ?? 20, state, preview: !!meta?.preview };
    });
    const completedLessons = lessons.filter((l) => l.state === "completed").length;
    const a = assess.find((x) => x.ref === m.id);
    const modSims = sims.filter((s) => s.module === m.id).map((s) => {
      const best = simBest.find((b) => b.sim_id === s.id)?.best ?? null;
      const half = Math.ceil(m.lessons.length / 2);
      const simUnlocked = enrolled && (s.certification ? allAssessmentsPassed || m.id !== "m20" : completedLessons >= half) && unlocked;
      return {
        id: s.id, title: s.title, certification: s.certification, best, difficulty: s.difficulty, minutes: s.estimatedMinutes,
        passed: best !== null && best * 100 >= settings.assessment.simulationPassPercent,
        unlocked: s.certification && m.id === "m20" ? enrolled && allAssessmentsPassed : simUnlocked,
      };
    });
    return {
      id: m.id, number: m.number, title: m.title, slug: m.slug, summary: m.summary, stage, unlocked, lessons, completedLessons,
      assessment: { unlocked: unlocked && completedLessons === lessons.length, passed: !!a?.passed, best: a?.best ?? null, attempts: a?.n ?? 0 },
      sims: modSims,
    };
  });
  const totalLessons = modules.reduce((a, m) => a + m.lessons.length, 0);
  const completed = modules.reduce((a, m) => a + m.completedLessons, 0);
  const certSims = modules.flatMap((m) => m.sims.filter((s) => s.certification));
  return {
    modules, totalLessons, completed, foundationsDone, allAssessmentsPassed,
    assessmentsPassed: modules.filter((m) => m.assessment.passed).length,
    certSimsPassed: certSims.filter((s) => s.passed).length, certSimsTotal: certSims.length,
    current: modules.flatMap((m) => m.lessons.map((l) => ({ ...l, module: m }))).find((l) => l.state === "current") ?? null,
  };
}

export async function canAccessLesson(userId: string | null, lessonId: string, enrolled: boolean): Promise<boolean> {
  const idx = await lessonIndex();
  const meta = idx.get(lessonId);
  if (!meta) return false;
  if (meta.preview) return true;
  if (!userId || !enrolled) return false;
  const p = await pathState(userId, enrolled);
  const l = p.modules.flatMap((m) => m.lessons).find((x) => x.id === lessonId);
  return !!l && l.state !== "locked";
}

// ============================================================ recommendations & revision

export async function recommendations(userId: string, enrolled: boolean) {
  const mastery = await masteryMap(userId);
  const idx = await lessonIndex();
  const path = await pathState(userId, enrolled);
  const assessed = mastery.filter((m) => m.mastery !== null);
  const weak = assessed.filter((m) => (m.mastery ?? 100) < 70).sort((a, b) => (a.mastery ?? 0) - (b.mastery ?? 0)).slice(0, 3);
  const completedIds = new Set(path.modules.flatMap((m) => m.lessons.filter((l) => l.state === "completed").map((l) => l.id)));
  const lessonsFor = (comp: string) =>
    [...idx.values()].filter((l) => l.competency === comp && completedIds.has(l.id)).slice(0, 2).map((l) => ({ id: l.id, title: l.title, module: l.module }));
  return {
    next: path.current,
    weak: weak.map((w) => ({ ...w, lessons: lessonsFor(w.id) })),
    strengths: assessed.filter((m) => (m.mastery ?? 0) >= 80).sort((a, b) => (b.mastery ?? 0) - (a.mastery ?? 0)).slice(0, 3),
    mastery,
    path,
  };
}

/**
 * Personalised revision session (deterministic for a user and day): spaced-repetition items
 * that are due, questions from the weakest competencies at a difficulty matched to current
 * mastery, and questions previously answered incorrectly. Uses the practice pool and lesson
 * checks only, so graded assessment and examination questions stay unseen.
 */
export async function buildRevision(userId: string, size = 10, focus?: string): Promise<Question[]> {
  const rnd = prng(hashSeed(`${userId}|${londonDay()}|${focus ?? ""}|${Date.now() >> 22}`));
  const path = await pathState(userId, true);
  const studied = path.modules.filter((m) => m.completedLessons > 0).map((m) => m.id);
  const modules = studied.length ? studied : [MODULES[0].id];
  const pool: Question[] = [];
  for (const m of modules) for (const q of await moduleQuestions(m)) if (q.pools?.[0] === "practice") pool.push(q);
  if (!pool.length) return [];
  const byId = new Map(pool.map((q) => [q.id, q]));
  const mastery = await masteryMap(userId);
  const masteryOf = (c: string) => mastery.find((m) => m.id === c)?.mastery ?? 50;
  const picked = new Map<string, Question>();
  const add = (q?: Question) => {
    if (q && !picked.has(q.id) && picked.size < size && (!focus || q.competency === focus)) picked.set(q.id, q);
  };
  // 1. Due spaced-repetition items.
  const due = await all<{ item_id: string }>("SELECT item_id FROM srs_items WHERE user_id = ? AND kind = 'question' AND due_at <= ? ORDER BY due_at LIMIT 30", userId, Date.now());
  for (const d of due.slice(0, Math.ceil(size * 0.4))) add(byId.get(d.item_id));
  // 2. Previously incorrect, not yet answered correctly since.
  const wrong = await all<{ question_id: string }>(
    `SELECT question_id FROM question_attempts WHERE user_id = ? GROUP BY question_id HAVING SUM(correct) = 0 ORDER BY MAX(created_at) DESC LIMIT 20`,
    userId,
  );
  for (const w of shuffle(wrong, rnd).slice(0, Math.ceil(size * 0.2))) add(byId.get(w.question_id));
  // 3. Weakest competencies with difficulty matched to mastery.
  const comps = mastery.filter((m) => pool.some((q) => q.competency === m.id)).sort((a, b) => (a.mastery ?? 50) - (b.mastery ?? 50));
  const seen = new Set((await all<{ question_id: string }>("SELECT DISTINCT question_id FROM question_attempts WHERE user_id = ? AND correct = 1", userId)).map((r) => r.question_id));
  for (const c of comps) {
    const m = masteryOf(c.id);
    const targetDiff = m < 50 ? 1 : m < 75 ? 2 : 3;
    const cands = shuffle(pool.filter((q) => q.competency === c.id && !seen.has(q.id)), rnd).sort((a, b) => Math.abs(a.difficulty - targetDiff) - Math.abs(b.difficulty - targetDiff));
    for (const q of cands.slice(0, 2)) add(q);
    if (picked.size >= size) break;
  }
  for (const q of shuffle(pool, rnd)) add(q);
  return [...picked.values()];
}

// ============================================================ daily challenge

export async function dailyChallenge(day = londonDay()) {
  const items = await dailyItems();
  if (!items.length) return null;
  // Interleave by competency so consecutive days rotate across competencies.
  const groups = new Map<string, typeof items>();
  for (const it of items) groups.set(it.competency, [...(groups.get(it.competency) ?? []), it]);
  const order: typeof items = [];
  const lists = [...groups.values()];
  for (let i = 0; order.length < items.length; i++) for (const l of lists) if (l[i]) order.push(l[i]);
  const n = Math.floor(Date.parse(`${day}T12:00:00Z`) / 86_400_000);
  return { item: order[n % order.length], day };
}

// ============================================================ achievements

export async function achievementStats(userId: string) {
  const [lessons, assess, simRows, daily, revision, flash, xp, exam, cert, revals, user] = await Promise.all([
    all<{ lesson_id: string }>("SELECT lesson_id FROM lesson_progress WHERE user_id = ? AND status = 'completed'", userId),
    all<{ ref: string; best: number; passed: number }>("SELECT ref, MAX(score) AS best, MAX(passed) AS passed FROM assessments WHERE user_id = ? AND kind = 'module' AND status = 'submitted' GROUP BY ref", userId),
    all<{ sim_id: string; best: number }>("SELECT sim_id, MAX(score) AS best FROM sim_attempts WHERE user_id = ? AND status = 'submitted' GROUP BY sim_id", userId),
    first<{ n: number }>("SELECT COUNT(*) AS n FROM daily_results WHERE user_id = ?", userId),
    first<{ n: number }>("SELECT COUNT(*) AS n FROM xp_events WHERE user_id = ? AND source_type = 'revision'", userId),
    first<{ n: number }>("SELECT COALESCE(SUM(reps + lapses), 0) AS n FROM srs_items WHERE user_id = ? AND kind = 'flashcard'", userId),
    totalXp(userId),
    first<{ n: number }>("SELECT COUNT(*) AS n FROM assessments WHERE user_id = ? AND kind = 'exam' AND passed = 1", userId),
    getMemberStatus(userId),
    first<{ n: number }>("SELECT COUNT(*) AS n FROM certification_periods WHERE user_id = ? AND reason IN ('renewed', 'reinstated')", userId),
    first<{ weekly_goal_days: number }>("SELECT weekly_goal_days FROM users WHERE id = ?", userId),
  ]);
  const cpd = await all<{ unit_id: string; completed_at: number; score: number }>("SELECT unit_id, completed_at, score FROM cpd_completions WHERE user_id = ?", userId);
  return { lessons, assess, simRows, daily: daily?.n ?? 0, revision: revision?.n ?? 0, flash: flash?.n ?? 0, xp, exam: exam?.n ?? 0, status: cert, revals: revals?.n ?? 0, cpd, goal: user?.weekly_goal_days ?? 4 };
}

async function ruleMet(rule: Record<string, any>, s: Awaited<ReturnType<typeof achievementStats>>, ctx: { userId: string; mastery?: Mastery[]; streak?: number; comeback?: boolean }): Promise<boolean> {
  const sims = await simulations();
  const settings = await getSettings();
  const done = new Set(s.lessons.map((l) => l.lesson_id));
  const passed = s.assess.filter((a) => a.passed);
  const getMastery = async () => (ctx.mastery ??= await masteryMap(ctx.userId));
  switch (rule.type) {
    case "lessons":
      return rule.count === "all" ? MODULES.every((m) => m.lessons.every((l) => done.has(l))) : done.size >= rule.count;
    case "stage": {
      const st = COURSE.stages.find((x) => x.id === rule.stage);
      return !!st && st.modules.every((m) => moduleById(m)?.lessons.every((l) => done.has(l)));
    }
    case "competency": {
      const m = (await getMastery()).find((x) => x.id === rule.competency);
      return (m?.mastery ?? 0) >= rule.min && (m?.evidence ?? 0) >= 8 && (!rule.module || passed.some((a) => a.ref === rule.module));
    }
    case "judgement": {
      const m = (await getMastery()).find((x) => x.id === "judgement");
      return (m?.mastery ?? 0) >= rule.min && s.simRows.filter((r) => r.best >= 0.8).length >= rule.sims;
    }
    case "assessments":
      return rule.count === "all" ? MODULES.every((m) => passed.some((a) => a.ref === m.id)) : passed.length >= rule.count;
    case "perfect":
      return s.assess.some((a) => a.best >= 0.999);
    case "sims":
      return s.simRows.length >= rule.count;
    case "sim_score":
      return s.simRows.some((r) => r.best * 100 >= rule.min);
    case "sim_firms": {
      const firms = new Set(s.simRows.map((r) => sims.find((x) => x.id === r.sim_id)?.firm).filter(Boolean));
      return firms.size >= Math.min(rule.count, new Set(sims.map((x) => x.firm)).size || rule.count);
    }
    case "cert_sims": {
      const cs = sims.filter((x) => x.certification);
      return cs.length > 0 && cs.every((c) => (s.simRows.find((r) => r.sim_id === c.id)?.best ?? 0) * 100 >= settings.assessment.simulationPassPercent);
    }
    case "streak":
      return (ctx.streak ??= (await streakInfo(ctx.userId)).current) >= rule.days;
    case "daily":
      return s.daily >= rule.count;
    case "weekly_goals":
      return (await weeklyGoalsMet(ctx.userId, s.goal)) >= rule.count;
    case "revision":
      return s.revision >= rule.count;
    case "flashcards":
      return s.flash >= rule.count;
    case "comeback":
      return !!ctx.comeback;
    case "xp":
      return s.xp >= rule.amount;
    case "exam":
      return s.exam > 0;
    case "certified":
      return !!s.status.certificate;
    case "active":
      return s.status.activeVerified;
    case "revalidated":
      return s.revals > 0;
    // ---- CPD (annual certification maintenance)
    case "cpd_units":
      return new Set(s.cpd.map((c) => c.unit_id)).size >= rule.count;
    case "cpd_period":
      return s.status.requirementMet || s.revals > 0;
    case "cpd_categories": {
      const passed = new Set(s.cpd.map((c) => c.unit_id));
      const cats = new Set(CPD_CATALOGUE.units.filter((u) => passed.has(u.id)).map((u) => u.category));
      return CPD_CATALOGUE.categories.every((c) => cats.has(c.id));
    }
    case "cpd_score":
      return s.cpd.some((c) => c.score * 100 >= rule.min);
    // ---- Free introductory lesson: badges recorded on a completed, claimed attempt
    case "free_lesson": {
      const rows = await all<{ state_json: string }>("SELECT state_json FROM free_lesson_attempts WHERE user_id = ? AND completed_at IS NOT NULL", ctx.userId);
      return rows.some((r) => { try { return (JSON.parse(r.state_json).badges ?? []).includes(rule.badge); } catch { return false; } });
    }
    default:
      return false;
  }
}

/** Evaluate all achievement rules; unlock new ones and award their XP. Returns newly unlocked definitions. */
export async function evaluateAchievements(userId: string, opts: { comeback?: boolean } = {}): Promise<AchievementDef[]> {
  const have = new Set((await all<{ achievement_id: string }>("SELECT achievement_id FROM user_achievements WHERE user_id = ?", userId)).map((r) => r.achievement_id));
  const pending = ACHIEVEMENTS.filter((a) => !have.has(a.id));
  if (!pending.length) return [];
  const stats = await achievementStats(userId);
  const ctx: { userId: string; mastery?: Mastery[]; streak?: number; comeback?: boolean } = { userId, comeback: opts.comeback };
  const unlocked: AchievementDef[] = [];
  for (const a of pending) {
    if (await ruleMet(a.rule, stats, ctx)) {
      const r = await run("INSERT OR IGNORE INTO user_achievements (user_id, achievement_id, unlocked_at) VALUES (?, ?, ?)", userId, a.id, Date.now());
      if (r.meta.changes) {
        unlocked.push(a);
        if (a.xp) await awardXp(userId, "achievement", a.id, a.xp);
      }
    }
  }
  return unlocked;
}

export async function unseenAchievements(userId: string): Promise<AchievementDef[]> {
  const rows = await all<{ achievement_id: string }>("SELECT achievement_id FROM user_achievements WHERE user_id = ? AND seen = 0", userId);
  if (rows.length) await run("UPDATE user_achievements SET seen = 1 WHERE user_id = ? AND seen = 0", userId);
  return rows.map((r) => ACHIEVEMENTS.find((a) => a.id === r.achievement_id)).filter(Boolean) as AchievementDef[];
}

// ============================================================ leaderboard (opt-in, pseudonymous)

export async function leaderboard(scope: "week" | "all" = "week") {
  const since = scope === "week" ? Date.parse(`${weekStart(londonDay())}T00:00:00Z`) : 0;
  return all<{ pseudonym: string; xp: number; user_id: string }>(
    `SELECT u.id AS user_id, COALESCE(u.pseudonym, 'Learner') AS pseudonym, SUM(x.amount) AS xp
     FROM xp_events x JOIN users u ON u.id = x.user_id
     WHERE u.leaderboard_opt_in = 1 AND u.status = 'active' AND x.created_at >= ?
     GROUP BY u.id ORDER BY xp DESC LIMIT 25`,
    since,
  );
}

export function firmName(id: string) {
  return firmById(id)?.name ?? id;
}
