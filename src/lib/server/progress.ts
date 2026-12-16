import { all, first, run } from "./db";
import { getLesson, lessonIndex, moduleById, moduleBySlug, MODULES } from "../content";
import type { Activity, Lesson, ModuleMeta } from "../content/types";
import { scoreActivity } from "../engine/scoring";
import { awardXp, canAccessLesson, evaluateAchievements, levelFor, totalXp, XP } from "./learning";
import { getMemberStatus } from "./status";
import { markPractice } from "./assessment";
import { track } from "./analytics";

/**
 * Lesson progress, activity results and inline checks for the lesson player.
 * Scores are always recomputed here from the content (the client score is ignored),
 * and XP is awarded through `awardXp`, whose unique constraint prevents farming.
 */

/** Score at which an activity counts as passed for XP purposes. */
export const ACTIVITY_PASS = 0.7;

export const lessonUrl = (moduleId: string, lessonId: string) => `/learn/${moduleId}/${lessonId}`;

export interface LessonNav { id: string; title: string; module: string; url: string }

/** Resolve a module (by id or slug) and one of its lessons; null if the pair is invalid. */
export async function resolveLesson(moduleParam: string, lessonId: string): Promise<{ module: ModuleMeta; lesson: Lesson } | null> {
  const module = moduleBySlug(moduleParam);
  if (!module || !module.lessons.includes(lessonId)) return null;
  const lesson = await getLesson(lessonId);
  if (!lesson) return null;
  return { module, lesson };
}

/** Previous and next lessons in course order (crossing module boundaries). */
export async function lessonNeighbours(lessonId: string): Promise<{ prev: LessonNav | null; next: LessonNav | null }> {
  const idx = await lessonIndex();
  const order = MODULES.flatMap((m) => m.lessons.map((l) => ({ id: l, module: m.id })));
  const i = order.findIndex((x) => x.id === lessonId);
  const nav = (x?: { id: string; module: string }): LessonNav | null =>
    x ? { id: x.id, module: x.module, title: idx.get(x.id)?.title ?? x.id, url: lessonUrl(x.module, x.id) } : null;
  return { prev: nav(order[i - 1]), next: nav(order[i + 1]) };
}

export function lessonItems(lesson: Lesson) {
  const checks: string[] = [];
  const activities: Activity[] = [];
  for (const b of lesson.blocks) {
    if (b.type === "check") checks.push(b.question.id);
    if (b.type === "activity") activities.push(b.activity);
  }
  return { checks, activities };
}

export interface LessonProgressRow { status: string; position: number; started_at: number; completed_at: number | null; updated_at: number }

export async function lessonProgress(userId: string, lessonId: string) {
  const lesson = await getLesson(lessonId);
  const row = await first<LessonProgressRow>("SELECT status, position, started_at, completed_at, updated_at FROM lesson_progress WHERE user_id = ? AND lesson_id = ?", userId, lessonId);
  const { checks, activities } = lesson ? lessonItems(lesson) : { checks: [], activities: [] };
  const acts = activities.length
    ? await all<{ activity_id: string; best_score: number; last_score: number; attempts: number }>(
        `SELECT activity_id, best_score, last_score, attempts FROM activity_results WHERE user_id = ? AND activity_id IN (${activities.map(() => "?").join(",")})`,
        userId, ...activities.map((a) => a.id),
      )
    : [];
  const chk = checks.length
    ? await all<{ question_id: string; correct: number }>(
        `SELECT question_id, MAX(correct) AS correct FROM question_attempts WHERE user_id = ? AND context = 'check' AND question_id IN (${checks.map(() => "?").join(",")}) GROUP BY question_id`,
        userId, ...checks,
      )
    : [];
  return {
    row,
    activities: Object.fromEntries(acts.map((a) => [a.activity_id, { best: a.best_score, last: a.last_score, attempts: a.attempts }])) as Record<string, { best: number; last: number; attempts: number }>,
    checks: Object.fromEntries(chk.map((c) => [c.question_id, { correct: !!c.correct }])) as Record<string, { correct: boolean }>,
    required: { checks, activities: activities.map((a) => a.id) },
  };
}

/** Access check shared by the page and the APIs. */
export async function lessonAccess(userId: string | null, lessonId: string) {
  const enrolled = userId ? (await getMemberStatus(userId)).enrolled : false;
  const ok = await canAccessLesson(userId, lessonId, enrolled);
  return { ok, enrolled };
}

async function setResume(userId: string, url: string) {
  await run("UPDATE users SET resume_url = ? WHERE id = ?", url.slice(0, 200), userId);
}

export async function startLesson(userId: string, lesson: Lesson) {
  const t = Date.now();
  await run(
    "INSERT INTO lesson_progress (user_id, lesson_id, module_id, status, position, started_at, updated_at) VALUES (?, ?, ?, 'started', 0, ?, ?) ON CONFLICT(user_id, lesson_id) DO UPDATE SET updated_at = excluded.updated_at",
    userId, lesson.id, lesson.module, t, t,
  );
  await setResume(userId, lessonUrl(lesson.module, lesson.id));
  await awardXp(userId, "noop", "", 0);
}

export async function saveLessonPosition(userId: string, lesson: Lesson, position: number) {
  const pos = Math.max(0, Math.min(lesson.blocks.length, Math.floor(Number(position) || 0)));
  const t = Date.now();
  await run(
    "INSERT INTO lesson_progress (user_id, lesson_id, module_id, status, position, started_at, updated_at) VALUES (?, ?, ?, 'started', ?, ?, ?) ON CONFLICT(user_id, lesson_id) DO UPDATE SET position = excluded.position, updated_at = excluded.updated_at",
    userId, lesson.id, lesson.module, pos, t, t,
  );
  await setResume(userId, lessonUrl(lesson.module, lesson.id));
  return pos;
}

/** Items still to attempt before the lesson may be marked complete. */
export async function outstandingItems(userId: string, lesson: Lesson) {
  const p = await lessonProgress(userId, lesson.id);
  return {
    checks: p.required.checks.filter((id) => !(id in p.checks)),
    activities: p.required.activities.filter((id) => !(id in p.activities)),
  };
}

export async function completeLesson(userId: string, lesson: Lesson) {
  const missing = await outstandingItems(userId, lesson);
  if (missing.checks.length || missing.activities.length) return { ok: false as const, missing };
  const before = await totalXp(userId);
  const t = Date.now();
  const prev = await first<{ status: string }>("SELECT status FROM lesson_progress WHERE user_id = ? AND lesson_id = ?", userId, lesson.id);
  await run(
    `INSERT INTO lesson_progress (user_id, lesson_id, module_id, status, position, started_at, completed_at, updated_at) VALUES (?, ?, ?, 'completed', ?, ?, ?, ?)
     ON CONFLICT(user_id, lesson_id) DO UPDATE SET status = 'completed', position = excluded.position, completed_at = COALESCE(lesson_progress.completed_at, excluded.completed_at), updated_at = excluded.updated_at`,
    userId, lesson.id, lesson.module, lesson.blocks.length, t, t, t,
  );
  const lessonXp = await awardXp(userId, "lesson", lesson.id, XP.lesson);
  const achievements = await evaluateAchievements(userId);
  const after = await totalXp(userId);
  const { next } = await lessonNeighbours(lesson.id);
  await setResume(userId, next ? next.url : lessonUrl(lesson.module, lesson.id));
  if (prev?.status !== "completed") await track("lesson_completed", { userId, props: { lesson: lesson.id } });
  const mod = moduleById(lesson.module)!;
  const doneInModule = (await first<{ n: number }>(
    `SELECT COUNT(*) AS n FROM lesson_progress WHERE user_id = ? AND status = 'completed' AND lesson_id IN (${mod.lessons.map(() => "?").join(",")})`,
    userId, ...mod.lessons,
  ))?.n ?? 0;
  return {
    ok: true as const,
    firstCompletion: prev?.status !== "completed",
    xpGained: after - before,
    lessonXp,
    levelBefore: levelFor(before),
    level: levelFor(after),
    achievements: achievements.map((a) => ({ id: a.id, title: a.title, description: a.description, tier: a.tier, xp: a.xp })),
    next,
    module: { id: mod.id, title: mod.title, completed: doneInModule, total: mod.lessons.length },
  };
}

export function findActivity(lesson: Lesson, activityId: string): Activity | null {
  for (const b of lesson.blocks) if (b.type === "activity" && b.activity.id === activityId) return b.activity;
  return null;
}

/** Re-score a learner's activity response from the content and store best/last score. */
export async function recordActivity(userId: string, lesson: Lesson, activityId: string, response: unknown) {
  const activity = findActivity(lesson, activityId);
  if (!activity) throw new Error("Unknown activity");
  const score = Math.round(scoreActivity(activity, response) * 1000) / 1000;
  const t = Date.now();
  await run(
    `INSERT INTO activity_results (user_id, activity_id, lesson_id, competency, last_score, best_score, attempts, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?)
     ON CONFLICT(user_id, activity_id) DO UPDATE SET last_score = excluded.last_score, best_score = MAX(activity_results.best_score, excluded.best_score), attempts = activity_results.attempts + 1, updated_at = excluded.updated_at`,
    userId, activity.id, lesson.id, activity.competency ?? lesson.competency, score, score, t,
  );
  const row = await first<{ best_score: number; attempts: number }>("SELECT best_score, attempts FROM activity_results WHERE user_id = ? AND activity_id = ?", userId, activity.id);
  let xp = 0;
  if (score >= ACTIVITY_PASS) xp += await awardXp(userId, "activity", activity.id, XP.activity);
  if (score >= 0.999) xp += await awardXp(userId, "activity-mastered", activity.id, XP.activityMastered);
  if (!xp) await awardXp(userId, "noop", "", 0);
  const achievements = xp ? await evaluateAchievements(userId) : [];
  return {
    score, best: row?.best_score ?? score, attempts: row?.attempts ?? 1, passed: score >= ACTIVITY_PASS, xp,
    achievements: achievements.map((a) => ({ id: a.id, title: a.title, tier: a.tier, xp: a.xp })),
  };
}

/** Mark an inline check through the shared practice marker (records the attempt and SRS). */
export async function answerCheck(userId: string, lesson: Lesson, questionId: string, response: unknown) {
  const isCheck = lesson.blocks.some((b) => b.type === "check" && b.question.id === questionId);
  if (!isCheck) throw new Error("Unknown check");
  const r = Array.isArray(response) ? response.slice(0, 12).map((x) => String(x).slice(0, 120)) : [];
  if (!r.length) throw new Error("Choose an answer first.");
  return markPractice(userId, questionId, r, "check");
}
