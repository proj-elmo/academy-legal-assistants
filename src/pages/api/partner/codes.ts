import type { APIRoute } from "astro";
import { createAccessCode, deactivateCode, formatCode, getPool } from "~/lib/server/groups";
import { orgAction } from "./_shared";

/** Access codes for a licence pool: generate (within available places) and switch off. */
export const POST: APIRoute = (ctx) =>
  orgAction(ctx, { perm: "groups", back: "groups", limit: 30 }, async ({ user, org, body }) => {
    const pool = await getPool(String(body.pool ?? ""));
    if (!pool || pool.partner_id !== org.id) return { ok: false, message: "Group licence not found.", status: 404 };
    const action = String(body.action ?? "");
    if (action === "create") {
      const uses = Number(body.uses);
      let expires: number | null = null;
      const raw = String(body.expires ?? "").trim();
      if (raw) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return { ok: false, message: "Enter the expiry as a date." };
        expires = Date.parse(`${raw}T23:59:59Z`);
      }
      const r = await createAccessCode(pool.id, uses, expires, user.id);
      if (!r.ok) return { ok: false, message: r.error };
      return { ok: true, message: `Access code ${formatCode(r.code)} created for ${Math.floor(uses)} ${Math.floor(uses) === 1 ? "person" : "people"}.`, data: { code: r.code } };
    }
    if (action === "deactivate") {
      const ok = await deactivateCode(String(body.code ?? ""), pool.id, user.id);
      return ok ? { ok: true, message: "Code switched off. Its unused places have returned to the licence." } : { ok: false, message: "Code not found.", status: 404 };
    }
    return { ok: false, message: "Unknown action." };
  });
