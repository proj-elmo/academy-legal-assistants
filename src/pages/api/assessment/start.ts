import type { APIRoute } from "astro";
import { apiUser, bad, json, readBody } from "~/lib/web/http";
import { examEligibility, moduleAssessmentEligibility, startAssessment, submitAssessment } from "~/lib/server/assessment";
import { cpdAccess, getEnabledCpdUnit } from "~/lib/server/cpd";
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
      let open = await first<{ id: string; deadline_at: number | null }>("SELECT id, deadline_at FROM assessments WHERE user_id = ? AND kind = 'exam' AND status = 'in_progress'", u.id);
      // Only a paper still within its time may be resumed without the eligibility checks. An expired one is
      // marked now, and its result (waiting period, attempt count) applies to the new start.
      if (open && open.deadline_at && open.deadline_at + 90_000 <= Date.now()) {
        await submitAssessment(u.id, open.id, true);
        open = null;
      }
      if (!open) {
        const e = await examEligibility(u.id);
        if (!e.ok) return fail(e.reasons[0] ?? "You are not yet eligible for the examination.", back);
        const honour = body.honour === true || body.honour === "on" || body.honour === "1" || body.honour === "yes";
        if (!honour) return fail("Please confirm the candidate declaration before you begin.", back);
      }
    } else if (kind === "cpd") {
      back = ref ? `/cpd/${ref}` : "/cpd";
      if (!ref || !(await getEnabledCpdUnit(ref))) return fail("Choose a CPD unit.", "/cpd");
      const access = await cpdAccess(u);
      if (!access.ok) return fail(access.message, back);
    } else {
      return bad("Unknown assessment type");
    }
    const id = await startAssessment(u.id, kind as "module" | "exam" | "cpd", kind === "module" || kind === "cpd" ? ref : null);
    const url = `/assessment/take/${id}`;
    return isForm ? ctx.redirect(url, 303) : json({ ok: true, id, url });
  } catch (err) {
    return fail(err instanceof Error ? err.message : "Could not start the assessment.", back);
  }
};
