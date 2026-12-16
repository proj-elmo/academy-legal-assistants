import { all, first, run } from "./db";
import { hashSeed, prng, shuffle } from "./crypto";
import { addDaysToDay, londonDay } from "./time";
import {
  ACHIEVEMENTS, COMPETENCIES, MODULES, competencyLabel, dailyItems, flashcardsFor, lessonIndex, moduleById, questionById,
  type AchievementDef,
} from "../content";
import type { Flashcard, Question } from "../content/types";
import { markQuestion } from "../engine/scoring";
import {
  XP, achievementStats, awardXp, buildRevision, dailyChallenge, evaluateAchievements, masteryMap, recordAttempt, streakInfo,
  updateSrs, weeklyGoalsMet, type Mastery,
} from "./learning";
import { markPractice } from "./assessment";

/**
 * Engagement features for the learner home: revision sessions, spaced-repetition
 * flashcards, the daily challenge, achievement progress and data export. XP is always
 * awarded through `awardXp`, whose UNIQUE(user, source type, source id) constraint makes
 * every award idempotent: one revision award and one flashcard award per London day,
 * one daily-challenge award per day.
 */

export const REVISION_SIZE = 10;
export const REVISION_MIN_ANSWERS = 5; // answers needed today before the daily revision XP is awarded
export const NEW_CARDS_PER_DAY = 15;
export const FLASHCARD_SESSION_MIN = 10; // cards reviewed today before the daily flashcard XP is awarded
export const COMEBACK_DAYS = 14;
export const DELETE_PHRASE = "DELETE MY ACCOUNT";

/** Canonical learner URL for a lesson. Kept in one place so the route can change without hunting. */
export function lessonHref(lessonId: string): string {
  return `/learn/${lessonId.slice(0, 3)}/${lessonId}`; // matches lessonUrl() in progress.ts
}
export const moduleHref = (moduleId: string) => `/learn#${moduleId}`;

// ------------------------------------------------------------------ time helpers (Europe/London)

const hourFmt = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", hourCycle: "h23" });

/** UTC timestamp of 00:00 Europe/London on the given day. */
export function londonDayStart(day: string = londonDay()): number {
  const noon = Date.parse(`${day}T12:00:00Z`);
  const offsetH = Number(hourFmt.format(new Date(noon))) - 12; // 0 (GMT) or 1 (BST)
  return Date.parse(`${day}T00:00:00Z`) - offsetH * 3_600_000;
}
export const msUntilNextLondonDay = () => londonDayStart(addDaysToDay(londonDay(), 1)) - Date.now();

// ------------------------------------------------------------------ question presentation

export interface EngageQuestion {
  id: string; format: Question["format"]; stem: string; competency: string; competencyLabel: string; difficulty: number;
  options?: { id: string; text: string }[]; targets?: { id: string; text: string }[];
}

/** Strip answers and explanations; shuffle option order deterministically (ordering questions are stored in answer order). */
export function toClientQuestion(q: Question, seed: string): EngageQuestion {
  const rnd = prng(hashSeed(`${seed}|${q.id}`));
  const opts = q.options?.map((o) => ({ id: o.id, text: o.text }));
  let options = opts;
  if (opts && q.format === "order") {
    options = shuffle(opts, rnd);
    for (let i = 0; i < 4 && options.every((o, j) => o.id === q.answer[j]); i++) options = shuffle(opts, rnd);
  } else if (opts && q.format !== "tf") options = shuffle(opts, rnd);
  if (q.format === "tf" && !options) options = [{ id: "t", text: "True" }, { id: "f", text: "False" }];
  return {
    id: q.id, format: q.format, stem: q.stem, competency: q.competency, competencyLabel: competencyLabel(q.competency), difficulty: q.difficulty ?? 1,
    options, targets: q.targets ? shuffle(q.targets.map((t) => ({ id: t.id, text: t.text })), rnd) : undefined,
  };
}

/** Readable model answer for feedback (option texts rather than ids). */
export function answerText(q: Question): string[] {
  const opt = (id: string) => q.options?.find((o) => o.id === id)?.text ?? (id === "t" ? "True" : id === "f" ? "False" : id);
  const tgt = (id: string) => q.targets?.find((o) => o.id === id)?.text ?? id;
  if (q.format === "fill") return [q.answer[0]];
  if (q.format === "match") return q.answer.map((p) => { const [a, b] = p.split(":"); return `${opt(a)} → ${tgt(b)}`; });
  return q.answer.map(opt);
}

// ------------------------------------------------------------------ comeback detection

/** True when today has no activity yet and the previous active day was at least COMEBACK_DAYS ago. */
export async function returningAfterBreak(userId: string): Promise<boolean> {
  const today = londonDay();
  const last = await first<{ day: string }>("SELECT MAX(day) AS day FROM activity_days WHERE user_id = ? AND frozen = 0", userId);
  if (!last?.day || last.day >= today) return false;
  return last.day <= addDaysToDay(today, -COMEBACK_DAYS);
}

// ------------------------------------------------------------------ revision

const isRevisable = (q: Question | null) => !!q && (q.pools?.[0] === "practice" || (!q.pools && !!q.lesson));

export async function revisionSession(userId: string, focus?: string) {
  const f = focus && COMPETENCIES.some((c) => c.id === focus) ? focus : undefined;
  const qs = await buildRevision(userId, REVISION_SIZE, f);
  const day = londonDay();
  return { focus: f ?? null, questions: qs.map((q) => toClientQuestion(q, `${userId}|${day}`)) };
}

export async function revisionAnsweredToday(userId: string) {
  const r = await first<{ n: number; c: number }>(
    "SELECT COUNT(*) AS n, COALESCE(SUM(correct), 0) AS c FROM question_attempts WHERE user_id = ? AND context = 'revision' AND created_at >= ?",
    userId, londonDayStart(),
  );
  return { answered: r?.n ?? 0, correct: r?.c ?? 0 };
}

export async function answerRevision(userId: string, questionId: string, response: string[]) {
  const q = await questionById(questionId);
  if (!isRevisable(q)) throw new Error("This question is not available for revision.");
  const back = await returningAfterBreak(userId);
  const r = await markPractice(userId, questionId, response, "revision");
  if (back) await evaluateAchievements(userId, { comeback: true });
  return { correct: r.correct, answer: r.answer, answerText: answerText(q!), explanation: r.explanation, xp: r.xp };
}

/** Called at the end of a session. Awards XP.revision once per London day if enough questions were answered today. */
export async function completeRevision(userId: string, competencies: string[]) {
  const today = await revisionAnsweredToday(userId);
  let xp = 0;
  const day = londonDay();
  const already = !!(await first("SELECT 1 FROM xp_events WHERE user_id = ? AND source_type = 'revision' AND source_id = ?", userId, day));
  if (today.answered >= REVISION_MIN_ANSWERS && !already) xp = await awardXp(userId, "revision", day, XP.revision);
  const unlocked = await evaluateAchievements(userId);
  const mastery = (await masteryMap(userId)).filter((m) => competencies.includes(m.id)).map((m) => ({ id: m.id, label: m.label, mastery: m.mastery }));
  return { xp, alreadyAwarded: already, answeredToday: today.answered, needed: REVISION_MIN_ANSWERS, mastery, unlocked: unlocked.map(pubAchievement) };
}

// ------------------------------------------------------------------ flashcards

export interface DeckModule { id: string; number: number; title: string; slug: string; total: number; due: number; fresh: number; learned: number }

/** Modules whose flashcards the learner may study: enrolled learners get unlocked or started modules, others the preview modules. */
export async function flashcardModuleIds(userId: string, enrolled: boolean, unlocked: Set<string>): Promise<string[]> {
  const idx = await lessonIndex();
  const started = new Set((await all<{ module_id: string }>("SELECT DISTINCT module_id FROM lesson_progress WHERE user_id = ?", userId)).map((r) => r.module_id));
  return MODULES.filter((m) => {
    if (!m.flashcards?.length) return false;
    if (enrolled) return unlocked.has(m.id) || started.has(m.id);
    return m.lessons.some((l) => idx.get(l)?.preview);
  }).map((m) => m.id);
}

interface SrsRow { item_id: string; due_at: number; reps: number; lapses: number; interval_days: number; updated_at: number }

async function flashRows(userId: string): Promise<Map<string, SrsRow>> {
  const rows = await all<SrsRow>("SELECT item_id, due_at, reps, lapses, interval_days, updated_at FROM srs_items WHERE user_id = ? AND kind = 'flashcard'", userId);
  return new Map(rows.map((r) => [r.item_id, r]));
}

/**
 * A card is graded at most once per day (the shortest interval is one day), so a card
 * whose single review happened today was introduced today.
 */
function todayCounts(rows: Map<string, SrsRow>) {
  const start = londonDayStart();
  let reviewed = 0, introduced = 0;
  for (const r of rows.values()) {
    if (r.updated_at < start) continue;
    reviewed++;
    if (r.reps + r.lapses === 1) introduced++;
  }
  return { reviewed, introduced };
}

export async function flashcardOverview(userId: string, moduleIds: string[]) {
  const rows = await flashRows(userId);
  const t = Date.now();
  const modules: DeckModule[] = moduleIds.map((id) => {
    const m = moduleById(id)!;
    const cards = flashcardsFor(id);
    let due = 0, fresh = 0, learned = 0;
    for (const c of cards) {
      const r = rows.get(c.id);
      if (!r) fresh++;
      else {
        if (r.due_at <= t) due++;
        if (r.interval_days >= 7) learned++;
      }
    }
    return { id, number: m.number, title: m.title, slug: m.slug, total: cards.length, due, fresh, learned };
  });
  const counts = todayCounts(rows);
  const future = [...rows.values()].filter((r) => r.due_at > t).sort((a, b) => a.due_at - b.due_at)[0];
  return { modules, ...counts, newLeft: Math.max(0, NEW_CARDS_PER_DAY - counts.introduced), nextDueAt: future?.due_at ?? null };
}

export interface ClientCard { id: string; front: string; back: string; module: string; moduleNumber: number; competency: string | null; isNew: boolean }

export async function flashcardQueue(userId: string, moduleIds: string[], only?: string) {
  const ids = only ? moduleIds.filter((m) => m === only) : moduleIds;
  const rows = await flashRows(userId);
  const counts = todayCounts(rows);
  const t = Date.now();
  const start = londonDayStart();
  const due: (Flashcard & { module: string; d: number })[] = [];
  const fresh: (Flashcard & { module: string })[] = [];
  for (const mid of ids) for (const c of flashcardsFor(mid)) {
    const r = rows.get(c.id);
    if (!r) fresh.push({ ...c, module: mid });
    else if (r.due_at <= t && r.updated_at < start) due.push({ ...c, module: mid, d: r.due_at });
  }
  due.sort((a, b) => a.d - b.d);
  const newLeft = Math.max(0, NEW_CARDS_PER_DAY - counts.introduced);
  const card = (c: Flashcard & { module: string }, isNew: boolean): ClientCard => ({
    id: c.id, front: c.front, back: c.back, module: c.module, moduleNumber: moduleById(c.module)?.number ?? 0,
    competency: c.competency ? competencyLabel(c.competency) : null, isNew,
  });
  return {
    cards: [...due.slice(0, 100).map((c) => card(c, false)), ...fresh.slice(0, newLeft).map((c) => card(c, true))],
    dueCount: due.length, newLeft, freshTotal: fresh.length, ...counts,
  };
}

export async function gradeFlashcard(userId: string, moduleIds: string[], cardId: string, grade: 0 | 1 | 2 | 3) {
  const mid = cardId.slice(0, 3);
  if (!moduleIds.includes(mid) || !flashcardsFor(mid).some((c) => c.id === cardId)) throw new Error("This card is not in your available decks.");
  const rows = await flashRows(userId);
  const existing = rows.get(cardId);
  const counts = todayCounts(rows);
  if (existing && existing.updated_at >= londonDayStart()) return { ok: true, already: true, xp: 0, reviewedToday: counts.reviewed, unlocked: [] };
  if (!existing && counts.introduced >= NEW_CARDS_PER_DAY) throw new Error(`You have introduced ${NEW_CARDS_PER_DAY} new cards today. New cards return tomorrow.`);
  const back = await returningAfterBreak(userId);
  await updateSrs(userId, cardId, "flashcard", grade > 0, grade);
  const reviewedToday = counts.reviewed + 1;
  let xp = 0;
  if (reviewedToday >= FLASHCARD_SESSION_MIN) xp = await awardXp(userId, "flashcards", londonDay(), XP.flashcardSession);
  else await awardXp(userId, "noop", "", 0); // records activity for the streak
  const next = await first<{ due_at: number }>("SELECT due_at FROM srs_items WHERE user_id = ? AND item_id = ?", userId, cardId);
  const unlocked = back || xp || reviewedToday % 10 === 0 ? await evaluateAchievements(userId, { comeback: back }) : [];
  return { ok: true, already: false, xp, reviewedToday, nextDueAt: next?.due_at ?? null, unlocked: unlocked.map(pubAchievement) };
}

// ------------------------------------------------------------------ daily challenge

export async function dailyFor(day: string) {
  const dc = await dailyChallenge(day);
  if (!dc) return null;
  const q = await questionById(dc.item.question.id) ?? (dc.item.question as Question);
  return { item: dc.item, q };
}

export async function dailyState(userId: string) {
  const today = londonDay();
  const yesterday = addDaysToDay(today, -1);
  const [t, y, rows, streak, count] = await Promise.all([
    dailyFor(today), dailyFor(yesterday),
    all<{ day: string; item_id: string; correct: number }>("SELECT day, item_id, correct FROM daily_results WHERE user_id = ? AND day >= ? ORDER BY day DESC", userId, addDaysToDay(today, -13)),
    streakInfo(userId),
    first<{ n: number; c: number }>("SELECT COUNT(*) AS n, COALESCE(SUM(correct), 0) AS c FROM daily_results WHERE user_id = ?", userId),
  ]);
  const todayRow = rows.find((r) => r.day === today) ?? null;
  const yRow = rows.find((r) => r.day === yesterday) ?? null;
  const history = Array.from({ length: 14 }, (_, i) => {
    const d = addDaysToDay(today, i - 13);
    const r = rows.find((x) => x.day === d);
    return { day: d, state: r ? (r.correct ? "correct" : "incorrect") : d === today ? "today" : "none" };
  });
  return {
    day: today,
    today: t && {
      id: t.item.id, title: t.item.title, scenario: t.item.scenario, competency: competencyLabel(t.item.competency),
      question: toClientQuestion(t.q, `${today}|daily`),
      result: todayRow ? { correct: !!todayRow.correct, answer: t.q.answer, answerText: answerText(t.q), explanation: t.q.explanation } : null,
    },
    yesterday: y && {
      title: y.item.title, scenario: y.item.scenario, competency: competencyLabel(y.item.competency), stem: y.q.stem,
      answerText: answerText(y.q), explanation: y.q.explanation, attempted: !!yRow, correct: !!yRow?.correct,
    },
    history, streak: streak.current, total: count?.n ?? 0, totalCorrect: count?.c ?? 0, nextInMs: msUntilNextLondonDay(),
  };
}

export async function answerDaily(userId: string, response: string[]) {
  const day = londonDay();
  const t = await dailyFor(day);
  if (!t) throw new Error("There is no daily challenge today.");
  const existing = await first<{ correct: number }>("SELECT correct FROM daily_results WHERE user_id = ? AND day = ?", userId, day);
  if (existing) return { already: true, correct: !!existing.correct, answer: t.q.answer, answerText: answerText(t.q), explanation: t.q.explanation, xp: 0, unlocked: [] };
  const ok = markQuestion(t.q, response);
  const ins = await run("INSERT OR IGNORE INTO daily_results (user_id, day, item_id, correct, created_at) VALUES (?, ?, ?, ?, ?)", userId, day, t.item.id, ok ? 1 : 0, Date.now());
  if (!ins.meta.changes) {
    const row = await first<{ correct: number }>("SELECT correct FROM daily_results WHERE user_id = ? AND day = ?", userId, day);
    return { already: true, correct: !!row?.correct, answer: t.q.answer, answerText: answerText(t.q), explanation: t.q.explanation, xp: 0, unlocked: [] };
  }
  const back = await returningAfterBreak(userId);
  await recordAttempt(userId, t.q, ok, "daily");
  const xp = await awardXp(userId, "daily", day, XP.daily + (ok ? XP.dailyCorrect : 0));
  const unlocked = await evaluateAchievements(userId, { comeback: back });
  const streak = await streakInfo(userId);
  return { already: false, correct: ok, answer: t.q.answer, answerText: answerText(t.q), explanation: t.q.explanation, xp, streak: streak.current, unlocked: unlocked.map(pubAchievement) };
}

// ------------------------------------------------------------------ achievements

export const pubAchievement = (a: AchievementDef) => ({ id: a.id, title: a.title, description: a.description, category: a.category, tier: a.tier, icon: a.icon, xp: a.xp });

export interface AchievementView extends AchievementDef { unlockedAt: number | null; progress: { current: number; target: number; unit: string } | null }

/** Every achievement with unlock time and, where it can be computed cheaply, progress towards it. */
export async function achievementViews(userId: string): Promise<AchievementView[]> {
  const [rows, s, streak, mastery] = await Promise.all([
    all<{ achievement_id: string; unlocked_at: number }>("SELECT achievement_id, unlocked_at FROM user_achievements WHERE user_id = ?", userId),
    achievementStats(userId),
    streakInfo(userId),
    masteryMap(userId),
  ]);
  const goals = await weeklyGoalsMet(userId, s.goal);
  const got = new Map(rows.map((r) => [r.achievement_id, r.unlocked_at]));
  const totalLessons = MODULES.reduce((a, m) => a + m.lessons.length, 0);
  const passed = s.assess.filter((a) => a.passed).length;
  const prog = (a: AchievementDef): AchievementView["progress"] => {
    const r = a.rule;
    const p = (current: number, target: number, unit: string) => ({ current: Math.min(current, target), target, unit });
    switch (r.type) {
      case "lessons": return p(s.lessons.length, r.count === "all" ? totalLessons : r.count, "lessons");
      case "assessments": return p(passed, r.count === "all" ? MODULES.length : r.count, "assessments passed");
      case "sims": return p(s.simRows.length, r.count, "simulations");
      case "daily": return p(s.daily, r.count, "daily challenges");
      case "revision": return p(s.revision, r.count, "revision days");
      case "flashcards": return p(s.flash, r.count, "card reviews");
      case "xp": return p(s.xp, r.amount, "XP");
      case "streak": return p(Math.max(streak.current, 0), r.days, "day streak");
      case "weekly_goals": return p(goals, r.count, "weeks");
      case "cpd_units": return p(new Set(s.cpd.map((c) => c.unit_id)).size, r.count, "CPD units");
      case "competency": {
        const m = mastery.find((x) => x.id === r.competency);
        return p(m?.mastery ?? 0, r.min, "% mastery");
      }
      default: return null;
    }
  };
  return ACHIEVEMENTS.map((a) => ({ ...a, unlockedAt: got.get(a.id) ?? null, progress: got.has(a.id) ? null : prog(a) }));
}

export async function recentAchievements(userId: string, limit = 4) {
  const rows = await all<{ achievement_id: string; unlocked_at: number; seen: number }>(
    "SELECT achievement_id, unlocked_at, seen FROM user_achievements WHERE user_id = ? ORDER BY unlocked_at DESC LIMIT ?", userId, limit,
  );
  return rows.map((r) => ({ def: ACHIEVEMENTS.find((a) => a.id === r.achievement_id)!, unlockedAt: r.unlocked_at, isNew: !r.seen })).filter((r) => r.def);
}

// ------------------------------------------------------------------ mastery helpers

export function masteryBand(m: number | null): { label: string; cls: string } {
  if (m === null) return { label: "Not yet assessed", cls: "none" };
  if (m < 50) return { label: "Developing", cls: "dev" };
  if (m < 70) return { label: "Competent", cls: "comp" };
  if (m < 85) return { label: "Proficient", cls: "prof" };
  return { label: "Strong", cls: "strong" };
}

export function groupMastery(ms: Mastery[]) {
  const groups = new Map<string, Mastery[]>();
  for (const m of ms) groups.set(m.group, [...(groups.get(m.group) ?? []), m]);
  return [...groups.entries()].map(([group, items]) => {
    const assessed = items.filter((i) => i.mastery !== null);
    return { group, items, average: assessed.length ? Math.round(assessed.reduce((a, b) => a + (b.mastery ?? 0), 0) / assessed.length) : null };
  });
}

/** Revision-ready questions due for spaced repetition now. */
export async function dueCounts(userId: string) {
  const r = await all<{ kind: string; n: number }>("SELECT kind, COUNT(*) AS n FROM srs_items WHERE user_id = ? AND due_at <= ? GROUP BY kind", userId, Date.now());
  return { questions: r.find((x) => x.kind === "question")?.n ?? 0, flashcards: r.find((x) => x.kind === "flashcard")?.n ?? 0 };
}

/** Stable suggested pseudonym (no personal data). */
export function suggestedPseudonym(userId: string): string {
  const words = ["Clerk", "Paralegal", "Diarist", "Archivist", "Scrivener", "Notary", "Registrar", "Docketeer"];
  const h = hashSeed(userId);
  return `${words[h % words.length]} ${1000 + (h % 9000)}`;
}

// ------------------------------------------------------------------ data export & deletion

const EXPORT_TABLES: [string, string][] = [
  ["enrolments", "SELECT course_id, status, source, amount_pence, currency, discount_code, created_at, updated_at FROM enrolments WHERE user_id = ?"],
  ["subscriptions", "SELECT plan, status, current_period_end, cancel_at_period_end, created_at, updated_at FROM subscriptions WHERE user_id = ?"],
  ["payments", "SELECT * FROM payments WHERE user_id = ?"],
  ["lesson_progress", "SELECT lesson_id, module_id, status, position, started_at, completed_at, updated_at FROM lesson_progress WHERE user_id = ?"],
  ["activity_results", "SELECT activity_id, lesson_id, competency, last_score, best_score, attempts, updated_at FROM activity_results WHERE user_id = ?"],
  ["question_attempts", "SELECT question_id, module_id, competency, difficulty, correct, context, created_at FROM question_attempts WHERE user_id = ?"],
  ["spaced_repetition", "SELECT item_id, kind, ease, interval_days, reps, lapses, due_at, last_result, updated_at FROM srs_items WHERE user_id = ?"],
  ["assessments", "SELECT id, kind, ref, status, started_at, deadline_at, submitted_at, score, passed FROM assessments WHERE user_id = ?"],
  ["simulation_attempts", "SELECT id, sim_id, status, answers_json, started_at, submitted_at, score, task_scores_json FROM sim_attempts WHERE user_id = ?"],
  ["xp_events", "SELECT source_type, source_id, amount, created_at FROM xp_events WHERE user_id = ?"],
  ["activity_days", "SELECT day, xp, actions, frozen FROM activity_days WHERE user_id = ?"],
  ["achievements", "SELECT achievement_id, unlocked_at FROM user_achievements WHERE user_id = ?"],
  ["daily_challenges", "SELECT day, item_id, correct, created_at FROM daily_results WHERE user_id = ?"],
  ["certificates", "SELECT credential_id, course_id, holder_name, issued_at, status, exam_score, revoked_at, revoked_reason FROM certificates WHERE user_id = ?"],
  ["verification", "SELECT valid_from, valid_until, last_revalidated_at, updated_at FROM verifications WHERE user_id = ?"],
  ["revalidations", "SELECT id, started_at, profile_confirmed_at, code_affirmed_at, completed_at, passed, valid_until FROM revalidations WHERE user_id = ?"],
  ["directory_profile", "SELECT * FROM profiles WHERE user_id = ?"],
  ["enquiries_received", "SELECT * FROM enquiries WHERE profile_user_id = ?"],
  ["emails_sent_to_you", "SELECT template, subject, status, created_at FROM email_outbox WHERE user_id = ?"],
  ["support_requests", "SELECT category, message, status, created_at, resolved_at FROM support_requests WHERE user_id = ?"],
];

export async function exportUserData(userId: string) {
  const user = await first<Record<string, unknown>>(
    `SELECT id, email, name, role, status, created_at, last_login_at, email_verified_at, marketing_opt_in, reminders_opt_in, leaderboard_opt_in,
     pseudonym, weekly_goal_days, streak_freezes, exam_time_multiplier, accommodation_note, distraction_free, resume_url FROM users WHERE id = ?`,
    userId,
  );
  const out: Record<string, unknown> = { exported_at: new Date().toISOString(), format: "Academy of Legal Assistants personal data export, v1", account: user };
  for (const [name, sql] of EXPORT_TABLES) {
    try {
      out[name] = await all(sql, userId);
    } catch (e) {
      out[name] = { error: "unavailable" };
    }
  }
  return out;
}

/**
 * Account deletion: the person is anonymised rather than hard-deleted so that payment and
 * credential records required for accounting and verification integrity remain consistent.
 * Profile is unlisted and stripped, sessions removed, leaderboard and marketing switched off.
 */
export async function anonymiseUser(userId: string) {
  const t = Date.now();
  const anonEmail = `deleted+${userId}@deleted.invalid`;
  const stmts: [string, ...unknown[]][] = [
    [
      `UPDATE users SET email = ?, name = 'Deleted user', status = 'deleted', marketing_opt_in = 0, reminders_opt_in = 0, leaderboard_opt_in = 0,
       pseudonym = NULL, accommodation_note = NULL, resume_url = NULL, unsubscribe_token = NULL WHERE id = ?`,
      anonEmail, userId,
    ],
    [
      `UPDATE profiles SET listed = 0, display_name = 'Deleted user', headline = NULL, location = NULL, bio = NULL, photo_key = NULL, experience_summary = NULL,
       employment_json = '[]', practice_areas_json = '[]', software_json = '[]', skills_json = '[]', qualifications_json = '[]', languages_json = '[]',
       availability = NULL, show_name_on_verification = 0, search_text = NULL, updated_at = ? WHERE user_id = ?`,
      t, userId,
    ],
    ["DELETE FROM sessions WHERE user_id = ?", userId],
    ["DELETE FROM login_tokens WHERE email = (SELECT email FROM users WHERE id = ?)", userId],
  ];
  // login_tokens must be cleared before the email is overwritten.
  await run(stmts[3][0], ...stmts[3].slice(1));
  for (const s of stmts.slice(0, 3)) await run(s[0], ...s.slice(1));
}

/** Resolve the flashcard decks this learner may study (enrolment-aware). */
export async function availableDecks(userId: string): Promise<{ enrolled: boolean; moduleIds: string[] }> {
  const { getMemberStatus } = await import("./status");
  const { pathState } = await import("./learning");
  const st = await getMemberStatus(userId);
  const unlocked = st.enrolled ? new Set((await pathState(userId, true)).modules.filter((m) => m.unlocked).map((m) => m.id)) : new Set<string>();
  return { enrolled: st.enrolled, moduleIds: await flashcardModuleIds(userId, st.enrolled, unlocked) };
}
