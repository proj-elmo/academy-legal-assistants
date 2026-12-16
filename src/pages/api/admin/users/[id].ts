import type { APIRoute } from "astro";
import { apiAdmin, readBody } from "~/lib/web/http";
import { backTo, setUserStatus, setUserRole, grantEnrolment, setAccommodation, resetExamCooldown } from "~/lib/server/admin";
import { clean } from "~/lib/server/security";

/** User administration actions (form POST → redirect with flash). Every branch writes audit(). */
export const POST: APIRoute = async (ctx) => {
  const me = apiAdmin(ctx);
  if (me instanceof Response) return me;
  const id = ctx.params.id ?? "";
  const b = await readBody(ctx.request);
  const back = `/admin/users/${id}`;
  try {
    switch (String(b.action ?? "")) {
      case "suspend": await setUserStatus(me, id, "suspended", ctx.request); return backTo(ctx, b, "Account suspended and signed out.", "ok", back);
      case "reactivate": await setUserStatus(me, id, "active", ctx.request); return backTo(ctx, b, "Account reactivated.", "ok", back);
      case "role": await setUserRole(me, id, String(b.role ?? ""), ctx.request); return backTo(ctx, b, "Role updated.", "ok", back);
      case "grant": await grantEnrolment(me, id, clean(b.note, 200), ctx.request); return backTo(ctx, b, "Complimentary enrolment granted.", "ok", back);
      case "accommodation": await setAccommodation(me, id, Number(b.multiplier), clean(b.note, 300), ctx.request); return backTo(ctx, b, "Exam accommodation saved.", "ok", back);
      case "reset-cooldown": await resetExamCooldown(me, id, ctx.request); return backTo(ctx, b, "Examination waiting period waived.", "ok", back);
      default: return backTo(ctx, b, "Unknown action.", "bad", back);
    }
  } catch (e) {
    return backTo(ctx, b, e instanceof Error ? e.message : "Action failed.", "bad", back);
  }
};
