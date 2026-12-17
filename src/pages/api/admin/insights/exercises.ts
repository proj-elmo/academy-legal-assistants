import type { APIRoute } from "astro";
import { apiAdmin, bad, json, readBody } from "~/lib/web/http";
import { first, run } from "~/lib/server/db";
import { audit } from "~/lib/server/security";
import { backTo, Invalid, str } from "~/lib/server/admin";
import { markExercise, publicExercise, validateExercise, type ExerciseSpec } from "~/lib/engine/exercise";

const ID = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** Interactive exercise specs ({{exercise:<id>}}). Specs are validated before saving; the test action marks a response server-side. */
export const POST: APIRoute = async (ctx) => {
  const me = apiAdmin(ctx);
  if (me instanceof Response) return me;
  const b = await readBody(ctx.request);
  if (b.action === "test") {
    const row = await first<{ id: string; title: string | null; spec_json: string }>("SELECT id, title, spec_json FROM ins_exercises WHERE id = ?", String(b.id ?? ""));
    if (!row) return bad("Exercise not found", 404);
    let spec: ExerciseSpec;
    try { spec = JSON.parse(row.spec_json); } catch { return bad("Saved spec is not valid JSON"); }
    if (validateExercise(spec).length) return bad("The saved spec has validation errors");
    return json({ ok: true, exercise: publicExercise(row.id, row.title, spec), result: markExercise(spec, b.response ?? {}) });
  }
  const back = "/admin/insights/exercises";
  b._back = back;
  try {
    if (b.action !== "save") throw new Invalid("Unknown action.");
    const id = str(b.id, "Id", 64, true);
    if (!ID.test(id)) throw new Invalid("Exercise ids use lower-case letters, digits and hyphens.");
    let spec: unknown;
    try { spec = JSON.parse(String(b.spec_json ?? "")); } catch { throw new Invalid("The spec is not valid JSON."); }
    const errs = validateExercise(spec);
    b._back = `${back}?edit=${encodeURIComponent(id)}#editor`;
    if (errs.length) throw new Invalid(`Not saved: ${errs.join("; ")}`);
    const kind = (spec as ExerciseSpec).kind;
    const title = str(b.title, "Title", 160) || null;
    const articleId = str(b.article_id, "Article", 60) || null;
    if (articleId && !(await first("SELECT 1 FROM ins_articles WHERE id = ?", articleId))) throw new Invalid("Unknown article.");
    const status = b.status === "inactive" ? "inactive" : "active";
    const t = Date.now();
    const existed = await first("SELECT 1 FROM ins_exercises WHERE id = ?", id);
    if (b.is_new === "1" && existed) throw new Invalid("An exercise with that id already exists.");
    await run(
      `INSERT INTO ins_exercises (id, kind, title, spec_json, article_id, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET kind = excluded.kind, title = excluded.title, spec_json = excluded.spec_json, article_id = excluded.article_id, status = excluded.status, updated_at = excluded.updated_at`,
      id, kind, title, JSON.stringify(spec, null, 2), articleId, status, t, t,
    );
    await audit(me.id, existed ? "insights.exercise_saved" : "insights.exercise_created", id, { kind, status }, ctx.request);
    return backTo(ctx, b, `Exercise “${id}” saved.`);
  } catch (e) {
    return backTo(ctx, b, e instanceof Error ? e.message : "Failed.", "bad", back);
  }
};
