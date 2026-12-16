import type { APIRoute } from "astro";
import { apiUser, bad, json, readBody } from "~/lib/web/http";
import { examEligibility, moduleAssessmentEligibility, startAssessment } from "~/lib/server/assessment";
import { revalidationEligibility } from "~/lib/server/assess-gate";
import { first } from "~/lib/server/db";

/** Start (or resume) a graded paper. Accepts JSON or a form post (then redirects). */
export const POST: APIRoute = async (ctx) => {
  const u = apiUser(ctx);
  if (u instanceof Response) return u;
  const isForm = !(ctx.request.headers.get("content-type") ?? "").includes("application/json");
  let body: Record<string, any>;
  try { body = await readBody(ctx.request); } catch { return bad("Invalid request"); }
  const kind = String(body.kind ?? "");
  const ref = body.ref ? String(body.ref) : null;
  const fail = (msg: string, back: string) => (isForm ? ctx.redirect(`${back}${back.includes("?") ? "&" : "?"}error=${encodeURIComponent(msg)}`, 303) : bad(msg, 403));

  let back = "/dashboard";
  try {
    if (kind === "module") {
      back = `/assessment/${ref ?? ""}`;
      if (!ref) return fail("Choose a module.", back);
      // Resuming an open attempt is always allowed.
      const open = await first<{ id: string }>("SELECT id FROM assessments WHERE user_id = ? AND kind = 'module' AND ref = ? AND status = 'in_progress'", u.id, ref);
      if (!open) {
        const e = await moduleAssessmentEligibility(u.id, ref);
        if (!e.ok) return fail(e.reason, back);
      }
    } else if (kind === "exam") {
      back = "/exam";
      const open = await first<{ id: string }>("SELECT id FROM assessments WHERE user_id = ? AND kind = 'exam' AND status = 'in_progress'", u.id);
      if (!open) {
        const e = await examEligibility(u.id);
        if (!e.ok) return fail(e.reasons[0] ?? "You are not yet eligible for the examination.", back);
        const honour = body.honour === true || body.honour === "on" || body.honour === "1" || body.honour === "yes";
        if (!honour) return fail("Please confirm the candidate declaration before you begin.", back);
      }
    } else if (kind === "revalidation") {
      back = "/revalidation";
      const open = await first<{ id: string }>("SELECT id FROM assessments WHERE user_id = ? AND kind = 'revalidation' AND status = 'in_progress'", u.id);
      if (!open) {
        const e = await revalidationEligibility(u.id);
        if (!e.ok) return fail(e.reason, back);
      }
    } else {
      return bad("Unknown assessment type");
    }
    const id = await startAssessment(u.id, kind as "module" | "exam" | "revalidation", kind === "module" ? ref : null);
    const url = `/assessment/take/${id}`;
    return isForm ? ctx.redirect(url, 303) : json({ ok: true, id, url });
  } catch (err) {
    return fail(err instanceof Error ? err.message : "Could not start the assessment.", back);
  }
};
