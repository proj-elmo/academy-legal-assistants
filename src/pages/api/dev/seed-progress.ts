import type { APIRoute } from "astro";
import { all, batch, run } from "~/lib/server/db";
import { getEnv, isProduction } from "~/lib/server/env";
import { hashSeed, newId, prng } from "~/lib/server/crypto";
import { addDaysToDay, londonDay } from "~/lib/server/time";
import { MODULES, flashcardsFor, moduleQuestions } from "~/lib/content";
import { XP, evaluateAchievements } from "~/lib/server/learning";
import { londonDayStart } from "~/lib/server/engagement";

/**
 * Test aid (never in production): seeds realistic learner progress for the signed-in user so
 * the dashboard and engagement pages can be reviewed. `?enrol=1` also enrols (via /api/dev/enrol
 * logic); `?reset=1` clears learning progress first; `?modules=3` sets how many modules are complete.
 */
const handler: APIRoute = async ({ locals, url }) => {
  if (isProduction() || getEnv().EMAIL_PROVIDER === "resend") return new Response("Not found", { status: 404 });
  const u = locals.user;
  if (!u) return new Response(JSON.stringify({ ok: false, error: "Sign in first" }), { status: 401, headers: { "content-type": "application/json" } });
  const uid = u.id;
  const tables = ["lesson_progress", "activity_results", "question_attempts", "srs_items", "xp_events", "activity_days", "user_achievements", "daily_results"];
  for (const t of tables) await run(`DELETE FROM ${t} WHERE user_id = ?`, uid);
  await run("DELETE FROM assessments WHERE user_id = ? AND kind = 'module'", uid);
  if (url.searchParams.get("reset") === "1" && url.searchParams.get("seed") !== "1") return json({ ok: true, reset: true });

  if (url.searchParams.get("enrol") === "1") {
    const { fulfilEnrolment } = await import("~/lib/server/payments");
    await fulfilEnrolment({ userId: uid, amount: 0, provider: "dev", providerRef: `dev-${uid}` });
  }
  const rnd = prng(hashSeed(uid));
  const nMods = Math.max(1, Math.min(MODULES.length, Number(url.searchParams.get("modules") ?? 3)));
  const today = londonDay();
  const t0 = Date.now();
  const dayTs = (d: number) => londonDayStart(addDaysToDay(today, -d)) + 10 * 3_600_000 + Math.floor(rnd() * 6 * 3_600_000);

  // Lessons: first nMods-1 modules complete, the last one part-way.
  const stmts: [string, ...unknown[]][] = [];
  let ago = 24;
  const done: string[] = [];
  MODULES.slice(0, nMods).forEach((m, i) => {
    const lessons = i < nMods - 1 ? m.lessons : m.lessons.slice(0, Math.ceil(m.lessons.length / 2));
    for (const l of lessons) {
      const ts = dayTs(Math.max(0, ago));
      ago -= 0.6;
      done.push(l);
      stmts.push(["INSERT OR REPLACE INTO lesson_progress (user_id, lesson_id, module_id, status, position, started_at, completed_at, updated_at) VALUES (?, ?, ?, 'completed', 99, ?, ?, ?)", uid, l, m.id, ts - 1_200_000, ts, ts]);
      stmts.push(["INSERT OR IGNORE INTO xp_events (user_id, source_type, source_id, amount, created_at) VALUES (?, 'lesson', ?, ?, ?)", uid, l, XP.lesson, ts]);
    }
    if (i === nMods - 1) {
      const next = m.lessons[lessons.length];
      if (next) stmts.push(["INSERT OR REPLACE INTO lesson_progress (user_id, lesson_id, module_id, status, position, started_at, updated_at) VALUES (?, ?, ?, 'started', 3, ?, ?)", uid, next, m.id, t0 - 7_200_000, t0 - 7_200_000]);
    } else {
      const ts = dayTs(Math.max(0, ago));
      stmts.push(["INSERT INTO assessments (id, user_id, kind, ref, paper_json, status, started_at, submitted_at, score, passed) VALUES (?, ?, 'module', ?, '{\"items\":[]}', 'submitted', ?, ?, ?, 1)", newId("as_"), uid, m.id, ts - 1_500_000, ts, 0.8 + rnd() * 0.15]);
      stmts.push(["INSERT OR IGNORE INTO xp_events (user_id, source_type, source_id, amount, created_at) VALUES (?, 'module-assessment', ?, ?, ?)", uid, m.id, XP.moduleAssessment, ts]);
    }
  });

  // Practice attempts with a competency-dependent accuracy so the mastery map has shape.
  for (const m of MODULES.slice(0, nMods)) {
    const qs = (await moduleQuestions(m.id)).filter((q) => q.pools?.[0] === "practice");
    for (const q of qs) {
      const bias = (hashSeed(q.competency) % 40) / 100 + 0.45;
      const ok = rnd() < bias ? 1 : 0;
      const ts = dayTs(Math.floor(rnd() * 20));
      stmts.push(["INSERT INTO question_attempts (user_id, question_id, module_id, competency, difficulty, correct, context, created_at) VALUES (?, ?, ?, ?, ?, ?, 'practice', ?)", uid, q.id, m.id, q.competency, q.difficulty ?? 1, ok, ts]);
      stmts.push(["INSERT OR REPLACE INTO srs_items (user_id, item_id, kind, ease, interval_days, reps, lapses, due_at, last_result, updated_at) VALUES (?, ?, 'question', 2.5, ?, ?, ?, ?, ?, ?)", uid, q.id, ok ? 3 : 1, ok ? 2 : 0, ok ? 0 : 1, ts + (ok ? 3 : 1) * 86_400_000, ok, ts]);
    }
    // Flashcards: about half reviewed, some due now.
    flashcardsFor(m.id).forEach((c, i) => {
      if (i % 2) return;
      const ts = dayTs(2 + (i % 6));
      const interval = 1 + (i % 4) * 2;
      stmts.push(["INSERT OR REPLACE INTO srs_items (user_id, item_id, kind, ease, interval_days, reps, lapses, due_at, last_result, updated_at) VALUES (?, ?, 'flashcard', 2.5, ?, ?, 0, ?, 1, ?)", uid, c.id, interval, 1 + (i % 3), ts + interval * 86_400_000, ts]);
    });
  }

  // Activity: a 9-day streak with one frozen day, and earlier scattered days.
  const days = [1, 2, 3, 4, 6, 7, 8, 9, 12, 13, 15, 18, 19, 22, 24];
  for (const d of days) stmts.push(["INSERT OR REPLACE INTO activity_days (user_id, day, xp, actions, frozen) VALUES (?, ?, ?, ?, 0)", uid, addDaysToDay(today, -d), 40 + Math.floor(rnd() * 80), 3 + Math.floor(rnd() * 8)]);
  stmts.push(["INSERT OR REPLACE INTO activity_days (user_id, day, xp, actions, frozen) VALUES (?, ?, 0, 0, 1)", uid, addDaysToDay(today, -5)]);
  for (const d of [1, 2, 3, 4, 7, 8, 12]) {
    const day = addDaysToDay(today, -d);
    const ok = rnd() < 0.7 ? 1 : 0;
    stmts.push(["INSERT OR REPLACE INTO daily_results (user_id, day, item_id, correct, created_at) VALUES (?, ?, 'seed', ?, ?)", uid, day, ok, dayTs(d)]);
    stmts.push(["INSERT OR IGNORE INTO xp_events (user_id, source_type, source_id, amount, created_at) VALUES (?, 'daily', ?, ?, ?)", uid, day, XP.daily + (ok ? XP.dailyCorrect : 0), dayTs(d)]);
  }
  for (const d of [2, 6, 13]) stmts.push(["INSERT OR IGNORE INTO xp_events (user_id, source_type, source_id, amount, created_at) VALUES (?, 'revision', ?, ?, ?)", uid, addDaysToDay(today, -d), XP.revision, dayTs(d)]);
  stmts.push(["UPDATE users SET streak_freezes = 1, pseudonym = COALESCE(pseudonym, 'Scrivener 4821') WHERE id = ?", uid]);
  for (let i = 0; i < stmts.length; i += 80) await batch(stmts.slice(i, i + 80));

  const unlocked = await evaluateAchievements(uid);
  // Leave the two most recent unseen so the dashboard shows the "new" state.
  const rows = await all<{ achievement_id: string }>("SELECT achievement_id FROM user_achievements WHERE user_id = ? ORDER BY unlocked_at", uid);
  for (const r of rows.slice(0, Math.max(0, rows.length - 2))) await run("UPDATE user_achievements SET seen = 1, unlocked_at = unlocked_at - 86400000 WHERE user_id = ? AND achievement_id = ?", uid, r.achievement_id);
  return json({ ok: true, lessons: done.length, unlocked: unlocked.map((a) => a.id) });
};

const json = (d: unknown) => new Response(JSON.stringify(d), { headers: { "content-type": "application/json" } });
export const GET = handler;
export const POST = handler;
