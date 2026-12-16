import type { APIRoute } from "astro";
import { apiUser, json } from "~/lib/web/http";
import { getEnv, isProduction } from "~/lib/server/env";
import { fulfilEnrolment } from "~/lib/server/payments";
import { MODULES, simulations } from "~/lib/content";
import { batch, run } from "~/lib/server/db";
import { newId } from "~/lib/server/crypto";

/**
 * Test aid (never in production). Enrols the signed-in user and marks progress complete so
 * graded assessments, simulations and the examination unlock.
 * Query: lessons=1 (default) · assessments=all|none|except:m01,m02 · sims=cert|all|none · expire=<assessmentId>
 */
export const POST: APIRoute = async (ctx) => {
  if (isProduction() || getEnv().EMAIL_PROVIDER === "resend") return new Response("Not found", { status: 404 });
  const u = apiUser(ctx);
  if (u instanceof Response) return u;
  const q = ctx.url.searchParams;
  const t = Date.now();
  await fulfilEnrolment({ userId: u.id, amount: 0, provider: "dev", providerRef: `dev-${u.id}` });
  const done: Record<string, number> = {};
  if (q.get("lessons") !== "0") {
    const rows: [string, ...unknown[]][] = MODULES.flatMap((m) => m.lessons.map((l) => [
      "INSERT INTO lesson_progress (user_id, lesson_id, module_id, status, position, started_at, completed_at, updated_at) VALUES (?, ?, ?, 'completed', 0, ?, ?, ?) ON CONFLICT(user_id, lesson_id) DO UPDATE SET status = 'completed', completed_at = excluded.completed_at",
      u.id, l, m.id, t, t, t,
    ] as [string, ...unknown[]]));
    for (let i = 0; i < rows.length; i += 50) await batch(rows.slice(i, i + 50));
    done.lessons = rows.length;
  }
  const a = q.get("assessments") ?? "none";
  if (a !== "none") {
    const except = a.startsWith("except:") ? a.slice(7).split(",") : [];
    const mods = MODULES.filter((m) => !except.includes(m.id));
    await batch(mods.map((m) => [
      "INSERT INTO assessments (id, user_id, kind, ref, paper_json, answers_json, status, started_at, deadline_at, submitted_at, score, passed, report_json) VALUES (?, ?, 'module', ?, '{\"items\":[],\"title\":\"dev\"}', '{}', 'submitted', ?, NULL, ?, 1, 1, ?)",
      newId("as_"), u.id, m.id, t - 3 * 86_400_000, t - 3 * 86_400_000,
      JSON.stringify({ correct: 0, total: 0, score: 1, passMark: 70, passed: true, competencies: [], modules: [], revision: [], timedOut: false }),
    ] as [string, ...unknown[]]));
    done.assessments = mods.length;
  }
  const s = q.get("sims") ?? "none";
  if (s !== "none") {
    const list = (await simulations()).filter((x) => s === "all" || x.certification);
    await batch(list.map((x) => [
      "INSERT INTO sim_attempts (id, user_id, sim_id, seed, status, answers_json, started_at, submitted_at, score, task_scores_json) VALUES (?, ?, ?, 1, 'submitted', '{}', ?, ?, 0.9, '[]')",
      newId("sa_"), u.id, x.id, t - 86_400_000, t - 86_400_000,
    ] as [string, ...unknown[]]));
    done.sims = list.length;
  }
  const exp = q.get("expire");
  if (exp) {
    await run("UPDATE assessments SET deadline_at = ? WHERE id = ? AND user_id = ?", t + Number(q.get("in") ?? 70) * 1000, exp, u.id);
    done.expire = 1;
  }
  return json({ ok: true, ...done });
};
