import type { APIRoute } from "astro";
import { apiAdmin, readBody } from "~/lib/web/http";
import { first, run } from "~/lib/server/db";
import { audit } from "~/lib/server/security";
import { backTo, Invalid, str } from "~/lib/server/admin";
import { STAFF_ROLES } from "~/lib/server/insights-admin";

/** Editorial team roles (ins_staff). Recorded now; see the team page for how access is granted. */
export const POST: APIRoute = async (ctx) => {
  const me = apiAdmin(ctx);
  if (me instanceof Response) return me;
  const b = await readBody(ctx.request);
  b._back = "/admin/insights/team";
  try {
    if (b.action === "add") {
      const email = str(b.email, "Email", 254, true).toLowerCase();
      const role = String(b.role ?? "");
      if (!(STAFF_ROLES as readonly string[]).includes(role)) throw new Invalid("Choose editor or contributor.");
      const u = await first<{ id: string; role: string }>("SELECT id, role FROM users WHERE lower(email) = ?", email);
      if (!u) throw new Invalid("No account uses that email. The person must register first.");
      await run("INSERT INTO ins_staff (user_id, role, created_by, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET role = excluded.role", u.id, role, me.id, Date.now());
      await audit(me.id, "insights.staff_set", u.id, { role }, ctx.request);
      return backTo(ctx, b, `Editorial role “${role}” recorded.`);
    }
    if (b.action === "remove") {
      const id = str(b.user_id, "User", 60, true);
      await run("DELETE FROM ins_staff WHERE user_id = ?", id);
      await audit(me.id, "insights.staff_removed", id, null, ctx.request);
      return backTo(ctx, b, "Editorial role removed.");
    }
    throw new Invalid("Unknown action.");
  } catch (e) {
    return backTo(ctx, b, e instanceof Error ? e.message : "Failed.", "bad");
  }
};
