import { all, first, parseJson, run } from "./db";
import { hashSeed, newId, prng, shuffle } from "./crypto";
import { MODULES, moduleById, moduleQuestions, questionById, revalidationQuestions, competencyLabel } from "../content";
import type { Question } from "../content/types";
import { markQuestion } from "../engine/scoring";
import { getSettings } from "./settings";
import { awardXp, evaluateAchievements, pathState, recordAttempt, XP } from "./learning";
import { sendEmail } from "./email";
import { appUrl } from "./env";
import { track } from "./analytics";
import { getMemberStatus } from "./status";

/**
 * Assessment engine. Papers are assembled server-side; the browser receives question
 * stems and options in a per-attempt shuffled order, never answers or explanations.
 * Marking happens on the server against the stored paper. Time limits are enforced
 * server-side (with a short network grace period).
 */

export type AssessmentKind = "module" | "exam" | "revalidation" | "revision" | "cpd";

interface PaperItem { id: string; opts?: string[]; targets?: string[] }
interface Paper { items: PaperItem[]; minutes?: number; title: string }
export interface AssessmentRow {
  id: string; user_id: string; kind: AssessmentKind; ref: string | null; paper_json: string; answers_json: string; status: string;
  started_at: number; deadline_at: number | null; submitted_at: number | null; score: number | null; passed: number | null; report_json: string | null;
}

const GRACE_MS = 90_000;

async function disabledIds(): Promise<Set<string>> {
  return new Set((await all<{ item_id: string }>("SELECT item_id FROM content_overrides WHERE disabled = 1")).map((r) => r.item_id));
}

function present(q: Question, rnd: () => number): PaperItem {
  const item: PaperItem = { id: q.id };
  if (q.options && q.format !== "tf") item.opts = shuffle(q.options.map((o) => o.id), rnd);
  if (q.format === "tf") item.opts = ["t", "f"];
  if (q.targets) item.targets = shuffle(q.targets.map((o) => o.id), rnd);
  return item;
}

/** Stratified draw: spread across competencies and difficulties, preferring unseen questions. */
function stratifiedDraw(pool: Question[], n: number, rnd: () => number, seen: Set<string>): Question[] {
  const fresh = shuffle(pool.filter((q) => !seen.has(q.id)), rnd);
  const stale = shuffle(pool.filter((q) => seen.has(q.id)), rnd);
  const ordered = [...fresh, ...stale];
  const byComp = new Map<string, Question[]>();
  for (const q of ordered) byComp.set(q.competency, [...(byComp.get(q.competency) ?? []), q]);
  const out: Question[] = [];
  const lists = shuffle([...byComp.values()], rnd);
  for (let i = 0; out.length < n && lists.some((l) => l[i]); i++) for (const l of lists) if (l[i] && out.length < n) out.push(l[i]);
  return out;
}

async function seenIds(userId: string, contexts: string[]): Promise<Set<string>> {
  const rows = await all<{ question_id: string }>(`SELECT DISTINCT question_id FROM question_attempts WHERE user_id = ? AND context IN (${contexts.map(() => "?").join(",")})`, userId, ...contexts);
  return new Set(rows.map((r) => r.question_id));
}

// ------------------------------------------------------------------ eligibility

export async function moduleAssessmentEligibility(userId: string, moduleId: string) {
  const s = await getSettings();
  const st = await getMemberStatus(userId);
  if (!st.enrolled) return { ok: false, reason: "Graded module assessments are available to enrolled candidates." };
  const p = await pathState(userId, true);
  const m = p.modules.find((x) => x.id === moduleId);
  if (!m) return { ok: false, reason: "Unknown module." };
  if (!m.assessment.unlocked) return { ok: false, reason: "The assessment opens when you have completed every lesson in this module." };
  const today = (await first<{ n: number }>("SELECT COUNT(*) AS n FROM assessments WHERE user_id = ? AND kind = 'module' AND ref = ? AND started_at > ?", userId, moduleId, Date.now() - 86_400_000))?.n ?? 0;
  if (today >= s.assessment.moduleDailyAttemptLimit) return { ok: false, reason: `Candidates may attempt this assessment ${s.assessment.moduleDailyAttemptLimit} times in any 24 hours. You can use a revision session to prepare before your next attempt.` };
  return { ok: true as const };
}

export async function examEligibility(userId: string) {
  const s = await getSettings();
  const st = await getMemberStatus(userId);
  const reasons: string[] = [];
  if (!st.enrolled) reasons.push("Enrol in the ALA certification programme.");
  const p = await pathState(userId, st.enrolled);
  if (!p.allAssessmentsPassed) reasons.push(`Pass all ${MODULES.length} graded module assessments (${p.assessmentsPassed} passed).`);
  if (p.certSimsPassed < p.certSimsTotal) reasons.push(`Pass every certification simulation (${p.certSimsPassed} of ${p.certSimsTotal} passed).`);
  if (st.certificate) reasons.push("You already hold ALA certification.");
  if (!st.certificate && st.enrolled && (await import("./payments").then((m) => m.instalmentArrears(userId)))) reasons.push("Bring your instalment payments up to date. You can continue studying in the meantime.");
  const exams = await all<{ started_at: number; submitted_at: number | null; passed: number | null; status: string }>("SELECT started_at, submitted_at, passed, status FROM assessments WHERE user_id = ? AND kind = 'exam' ORDER BY started_at DESC", userId);
  const lastFail = exams.find((e) => e.status === "submitted" && !e.passed);
  let availableAt: number | null = null;
  // An administrator may waive the waiting period (recorded in the audit log by /admin).
  const waived = lastFail?.submitted_at
    ? await first("SELECT id FROM audit_log WHERE action = 'admin.exam_cooldown_reset' AND target = ? AND created_at > ? LIMIT 1", userId, lastFail.submitted_at)
    : null;
  if (lastFail?.submitted_at && !waived) {
    const at = lastFail.submitted_at + s.assessment.examCooldownDays * 86_400_000;
    if (at > Date.now()) { availableAt = at; reasons.push("A waiting period applies after an unsuccessful attempt, so that you can revise the competencies where you lost marks."); }
  }
  const submitted = exams.filter((e) => e.status === "submitted").length;
  if (s.assessment.examMaxAttempts > 0 && submitted >= s.assessment.examMaxAttempts) reasons.push("You have used the maximum number of examination attempts. Contact the Academy to discuss your options.");
  return { ok: reasons.length === 0, reasons, availableAt, attempts: submitted, path: p };
}

// ------------------------------------------------------------------ create

export async function startAssessment(userId: string, kind: AssessmentKind, ref: string | null, opts: { extraTime?: number } = {}): Promise<string> {
  const s = await getSettings();
  // Resume an unfinished attempt rather than starting another.
  const open = await first<AssessmentRow>("SELECT * FROM assessments WHERE user_id = ? AND kind = ? AND COALESCE(ref, '') = ? AND status = 'in_progress' ORDER BY started_at DESC LIMIT 1", userId, kind, ref ?? "");
  if (open) {
    if (!open.deadline_at || open.deadline_at + GRACE_MS > Date.now()) return open.id;
    await submitAssessment(userId, open.id, true);
  }
  const off = await disabledIds();
  const rnd = prng(hashSeed(`${userId}|${kind}|${ref}|${Date.now()}`));
  let questions: Question[] = [];
  let minutes: number | undefined;
  let title = "";
  if (kind === "module") {
    const m = moduleById(ref ?? "");
    if (!m) throw new Error("Unknown module");
    const qs = (await moduleQuestions(m.id)).filter((q) => !off.has(q.id));
    const seen = await seenIds(userId, ["assessment"]);
    questions = stratifiedDraw(qs.filter((q) => q.pools?.[0] === "assessment"), s.assessment.moduleQuestionCount, rnd, seen);
    if (questions.length < s.assessment.moduleQuestionCount)
      questions.push(...stratifiedDraw(qs.filter((q) => q.pools?.[0] === "practice" && !questions.includes(q)), s.assessment.moduleQuestionCount - questions.length, rnd, seen));
    title = `Module ${m.number} assessment: ${m.title}`;
  } else if (kind === "exam") {
    const seen = await seenIds(userId, ["exam"]);
    const per = Math.floor(s.assessment.examQuestionCount / MODULES.length);
    let remaining = s.assessment.examQuestionCount;
    const leftovers: Question[] = [];
    for (const m of MODULES) {
      const pool = (await moduleQuestions(m.id)).filter((q) => q.pools?.[0] === "exam" && !off.has(q.id));
      const pick = stratifiedDraw(pool, per, rnd, seen);
      questions.push(...pick);
      remaining -= pick.length;
      leftovers.push(...pool.filter((q) => !pick.includes(q)));
    }
    questions.push(...stratifiedDraw(leftovers, remaining, rnd, seen));
    questions = shuffle(questions, rnd);
    const u = await first<{ exam_time_multiplier: number }>("SELECT exam_time_multiplier FROM users WHERE id = ?", userId);
    const mult = Math.max(u?.exam_time_multiplier ?? 1, opts.extraTime ?? 1);
    minutes = Math.round(s.assessment.examMinutes * mult);
    title = "Final certification examination";
  } else if (kind === "revalidation") {
    const pool = (await revalidationQuestions()).filter((q) => !off.has(q.id));
    questions = shuffle(stratifiedDraw(pool, s.revalidation.questionCount, rnd, await seenIds(userId, ["revalidation"])), rnd);
    minutes = s.revalidation.minutes;
    title = "Annual professional knowledge reassessment";
  } else if (kind === "cpd") {
    // CPD unit assessment: drawn from the unit's own bank, untimed, server-marked, retakes allowed.
    const { getEnabledCpdUnit } = await import("./cpd");
    const unit = await getEnabledCpdUnit(ref ?? "");
    if (!unit) throw new Error("Unknown CPD unit");
    const pool = unit.questions.filter((q) => !off.has(q.id)).map((q) => ({ ...q, pools: ["assessment" as const] }));
    questions = shuffle(stratifiedDraw(pool, s.cpd.questionCount, rnd, await seenIds(userId, ["cpd"])), rnd);
    title = `CPD assessment: ${unit.title}`;
  }
  if (!questions.length) throw new Error("No questions available for this assessment.");
  const paper: Paper = { items: questions.map((q) => present(q, rnd)), minutes, title };
  const id = newId("as_");
  const t = Date.now();
  // The unique open-attempt index makes concurrent starts converge on one attempt.
  const ins = await run(
    "INSERT INTO assessments (id, user_id, kind, ref, paper_json, status, started_at, deadline_at) VALUES (?, ?, ?, ?, ?, 'in_progress', ?, ?) ON CONFLICT DO NOTHING",
    id, userId, kind, ref, JSON.stringify(paper), t, minutes ? t + minutes * 60_000 : null,
  );
  if (!ins.meta.changes) {
    const winner = await first<{ id: string }>("SELECT id FROM assessments WHERE user_id = ? AND kind = ? AND COALESCE(ref, '') = ? AND status = 'in_progress' LIMIT 1", userId, kind, ref ?? "");
    if (winner) return winner.id;
    throw new Error("Could not start the assessment. Please try again.");
  }
  if (kind === "exam") await track("exam_started", { userId });
  return id;
}

// ------------------------------------------------------------------ client view (no answers)

export interface ClientQuestion { id: string; n: number; format: Question["format"]; stem: string; options?: { id: string; text: string }[]; targets?: { id: string; text: string }[]; competency: string }

export async function clientPaper(row: AssessmentRow): Promise<{ title: string; questions: ClientQuestion[]; answers: Record<string, string[]>; deadline: number | null }> {
  const paper = parseJson<Paper>(row.paper_json, { items: [], title: "" });
  const questions: ClientQuestion[] = [];
  let n = 1;
  for (const it of paper.items) {
    const q = await questionById(it.id);
    if (!q) continue;
    const byId = new Map((q.options ?? []).map((o) => [o.id, o]));
    const tById = new Map((q.targets ?? []).map((o) => [o.id, o]));
    questions.push({
      id: q.id, n: n++, format: q.format, stem: q.stem, competency: competencyLabel(q.competency),
      options: it.opts?.map((id) => byId.get(id)!).filter(Boolean).map((o) => ({ id: o.id, text: o.text })) ?? (q.format === "tf" ? [{ id: "t", text: "True" }, { id: "f", text: "False" }] : undefined),
      targets: it.targets?.map((id) => tById.get(id)!).filter(Boolean).map((o) => ({ id: o.id, text: o.text })),
    });
  }
  return { title: paper.title, questions, answers: parseJson(row.answers_json, {}), deadline: row.deadline_at };
}

export async function getAssessment(userId: string, id: string) {
  return first<AssessmentRow>("SELECT * FROM assessments WHERE id = ? AND user_id = ?", id, userId);
}

export async function saveAnswers(userId: string, id: string, answers: Record<string, unknown>) {
  const row = await getAssessment(userId, id);
  if (!row || row.status !== "in_progress") throw new Error("This attempt is no longer open.");
  if (row.deadline_at && Date.now() > row.deadline_at + GRACE_MS) throw new Error("Time is up for this attempt.");
  const paper = parseJson<Paper>(row.paper_json, { items: [], title: "" });
  const allowed = new Set(paper.items.map((i) => i.id));
  const cur = parseJson<Record<string, string[]>>(row.answers_json, {});
  for (const [k, v] of Object.entries(answers ?? {})) {
    if (!allowed.has(k)) continue;
    if (!Array.isArray(v)) continue;
    cur[k] = v.slice(0, 12).map((x) => String(x).slice(0, 120));
  }
  await run("UPDATE assessments SET answers_json = ? WHERE id = ? AND status = 'in_progress'", JSON.stringify(cur), id);
  return Object.keys(cur).length;
}

// ------------------------------------------------------------------ marking

export interface Report {
  correct: number; total: number; score: number; passMark: number; passed: boolean;
  competencies: { id: string; label: string; correct: number; total: number }[];
  modules: { id: string; title: string; correct: number; total: number }[];
  review?: { id: string; stem: string; correct: boolean; explanation: string; given: string[]; answer: string[]; options?: { id: string; text: string }[]; targets?: { id: string; text: string }[]; format: string }[];
  revision: { competency: string; label: string }[];
  timedOut: boolean;
}

export async function submitAssessment(userId: string, id: string, timedOut = false): Promise<Report> {
  const row = await getAssessment(userId, id);
  if (!row) throw new Error("Not found");
  if (row.status !== "in_progress") return parseJson<Report>(row.report_json, null as unknown as Report);
  const s = await getSettings();
  const paper = parseJson<Paper>(row.paper_json, { items: [], title: "" });
  const answers = parseJson<Record<string, string[]>>(row.answers_json, {});
  const passMark = row.kind === "module" ? s.assessment.modulePassPercent : row.kind === "exam" ? s.assessment.examPassPercent : row.kind === "cpd" ? s.cpd.passPercent : s.revalidation.passPercent;
  const comp = new Map<string, { correct: number; total: number }>();
  const mods = new Map<string, { correct: number; total: number }>();
  const review: NonNullable<Report["review"]> = [];
  let correct = 0;
  const context = row.kind === "module" ? "assessment" : row.kind;
  const marked: { q: Question; ok: boolean }[] = [];
  for (const it of paper.items) {
    const q = await questionById(it.id);
    if (!q) continue;
    const ok = markQuestion(q, answers[q.id]);
    if (ok) correct++;
    const c = comp.get(q.competency) ?? { correct: 0, total: 0 };
    c.total++; if (ok) c.correct++;
    comp.set(q.competency, c);
    if (q.module) {
      const m = mods.get(q.module) ?? { correct: 0, total: 0 };
      m.total++; if (ok) m.correct++;
      mods.set(q.module, m);
    }
    marked.push({ q, ok });
    // Module and CPD assessments show a full review after submission; exam and revalidation papers stay confidential.
    if (row.kind === "module" || row.kind === "cpd") review.push({ id: q.id, stem: q.stem, correct: ok, explanation: q.explanation, given: answers[q.id] ?? [], answer: q.answer, options: q.options, targets: q.targets, format: q.format });
  }
  const total = paper.items.length;
  const score = total ? correct / total : 0;
  const passed = score * 100 >= passMark;
  const competencies = [...comp.entries()].map(([id, v]) => ({ id, label: competencyLabel(id), ...v })).sort((a, b) => a.correct / a.total - b.correct / b.total);
  const report: Report = {
    correct, total, score, passMark, passed, competencies,
    modules: [...mods.entries()].map(([id, v]) => ({ id, title: moduleById(id)?.title ?? id, ...v })),
    review: row.kind === "module" || row.kind === "cpd" ? review : undefined,
    revision: competencies.filter((c) => c.correct / c.total < passMark / 100).map((c) => ({ competency: c.id, label: c.label })),
    timedOut,
  };
  const upd = await run(
    "UPDATE assessments SET status = 'submitted', submitted_at = ?, score = ?, passed = ?, report_json = ? WHERE id = ? AND status = 'in_progress'",
    Date.now(), score, passed ? 1 : 0, JSON.stringify(report), id,
  );
  if (!upd.meta.changes) return report; // concurrent submit: the other request records the answers
  // Answers feed practice history and spaced repetition only once the attempt has been claimed.
  for (const m of marked) await recordAttempt(userId, m.q, m.ok, context);
  const u = await first<{ email: string; name: string }>("SELECT email, name FROM users WHERE id = ?", userId);
  if (row.kind === "module" && passed) await awardXp(userId, "module-assessment", row.ref ?? id, XP.moduleAssessment + (score === 1 ? 50 : 0));
  if (row.kind === "exam") {
    await track(passed ? "exam_passed" : "exam_failed", { userId, props: { score } });
    if (passed) {
      await awardXp(userId, "exam", "acla", XP.examPass);
      const { issueCertificate } = await import("./certification");
      await issueCertificate(userId, id, score);
    }
  }
  if (row.kind === "cpd") {
    const { recordCpdResult } = await import("./cpd");
    await recordCpdResult(userId, id);
  }
  if (row.kind !== "revalidation" && row.kind !== "cpd" && u) {
    const title = row.kind === "module" ? `Module ${moduleById(row.ref ?? "")?.number} assessment` : "Final certification examination";
    await sendEmail("assessment-result", u.email, {
      title, score: Math.round(score * 100), pass: passMark, passed: passed ? "yes" : "no", url: appUrl(`/learn/assessment/result/${id}`),
      retake: row.kind === "exam" && !passed ? `You can retake the examination after ${s.assessment.examCooldownDays} days.` : row.kind === "module" && !passed ? "Revision recommended. You can retake the assessment when you are ready." : "",
    }, userId);
  }
  await evaluateAchievements(userId);
  return report;
}

/** Immediate-feedback marking for practice, revision and daily questions (never exam pool). */
export async function markPractice(userId: string, questionId: string, response: string[], context: "check" | "practice" | "revision" | "daily") {
  const q = await questionById(questionId);
  if (!q) throw new Error("Unknown question");
  if (q.pools?.[0] === "exam" || q.pools?.[0] === "assessment" || q.id.startsWith("rv-")) throw new Error("This question is reserved for graded assessment.");
  const ok = markQuestion(q, response);
  await recordAttempt(userId, q, ok, context);
  let xp = 0;
  if (ok && context === "check") xp = await awardXp(userId, "check", q.id, XP.checkCorrect);
  else if (ok && (context === "revision" || context === "practice")) xp = await awardXp(userId, "practice-correct", `${q.id}:${new Date().toISOString().slice(0, 10)}`, 2);
  else await awardXp(userId, "noop", "", 0);
  return { correct: ok, answer: q.answer, explanation: q.explanation, xp };
}
