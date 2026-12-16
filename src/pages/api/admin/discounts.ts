import type { APIRoute } from "astro";
import { apiAdmin, readBody } from "~/lib/web/http";
import { first, run } from "~/lib/server/db";
import { audit } from "~/lib/server/security";
import { backTo, Invalid, intIn, poundsToPence, str, londonMidnight } from "~/lib/server/admin";
import { addDaysToDay } from "~/lib/server/time";

const BACK = "/admin/discounts";

function parse(b: Record<string, any>) {
  const percent = b.percent_off === "" || b.percent_off === undefined ? null : intIn(b.percent_off, "Percent off", 1, 100);
  const amount = b.amount_off === "" || b.amount_off === undefined ? null : poundsToPence(b.amount_off, "Amount off", 0, 10_000) || null;
  if (!percent && !amount) throw new Invalid("Enter a percentage or an amount off.");
  const product = b.product === "membership" ? "membership" : "certification";
  const max = b.max_redemptions === "" || b.max_redemptions === undefined ? null : intIn(b.max_redemptions, "Max redemptions", 1, 1_000_000);
  let expires: number | null = null;
  if (b.expires) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(b.expires))) throw new Invalid("Expiry must be a date.");
    expires = londonMidnight(addDaysToDay(String(b.expires), 1)); // valid through the end of that London day
  }
  return { description: str(b.description, "Description", 200) || null, percent, amount, product, max, expires, active: b.active === "on" || b.active === "1" ? 1 : 0 };
}

/** Discount code CRUD. Redeemed codes can be deactivated but not deleted. */
export const POST: APIRoute = async (ctx) => {
  const me = apiAdmin(ctx);
  if (me instanceof Response) return me;
  const b = await readBody(ctx.request);
  const code = String(b.code ?? "").trim().toUpperCase();
  try {
    if (!/^[A-Z0-9_-]{3,32}$/.test(code)) throw new Invalid("Code must be 3–32 letters, digits, - or _.");
    const existing = await first<{ code: string; redemptions: number; active: number }>("SELECT code, redemptions, active FROM discount_codes WHERE code = ? COLLATE NOCASE", code);
    switch (b.action) {
      case "create": {
        if (existing) throw new Invalid(`Code ${code} already exists.`);
        const d = parse(b);
        await run(
          "INSERT INTO discount_codes (code, description, percent_off, amount_off_pence, product, max_redemptions, redemptions, expires_at, active, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)",
          code, d.description, d.percent, d.amount, d.product, d.max, d.expires, d.active, Date.now(),
        );
        await audit(me.id, "admin.discount_create", code, d, ctx.request);
        return backTo(ctx, b, `Discount code ${code} created.`, "ok", BACK);
      }
      case "update": {
        if (!existing) throw new Invalid("Code not found.");
        const d = parse(b);
        await run(
          "UPDATE discount_codes SET description = ?, percent_off = ?, amount_off_pence = ?, product = ?, max_redemptions = ?, expires_at = ?, active = ? WHERE code = ?",
          d.description, d.percent, d.amount, d.product, d.max, d.expires, d.active, existing.code,
        );
        await audit(me.id, "admin.discount_update", existing.code, d, ctx.request);
        return backTo(ctx, b, `Discount code ${existing.code} updated.`, "ok", BACK);
      }
      case "toggle": {
        if (!existing) throw new Invalid("Code not found.");
        await run("UPDATE discount_codes SET active = ? WHERE code = ?", existing.active ? 0 : 1, existing.code);
        await audit(me.id, existing.active ? "admin.discount_deactivate" : "admin.discount_activate", existing.code, undefined, ctx.request);
        return backTo(ctx, b, `Code ${existing.code} ${existing.active ? "deactivated" : "activated"}.`, "ok", BACK);
      }
      case "delete": {
        if (!existing) throw new Invalid("Code not found.");
        if (existing.redemptions > 0) throw new Invalid("This code has been redeemed; deactivate it instead.");
        await run("DELETE FROM discount_codes WHERE code = ?", existing.code);
        await audit(me.id, "admin.discount_delete", existing.code, undefined, ctx.request);
        return backTo(ctx, b, `Code ${existing.code} deleted.`, "ok", BACK);
      }
      default:
        throw new Invalid("Unknown action.");
    }
  } catch (e) {
    if (b.action === "update") b._back = `${BACK}?edit=${encodeURIComponent(code)}`;
    return backTo(ctx, b, e instanceof Error ? e.message : "Failed.", "bad", BACK);
  }
};
