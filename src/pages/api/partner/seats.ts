import type { APIRoute } from "astro";
import { getPool, inviteSeats, parseEmails, revokeSeat } from "~/lib/server/groups";
import { orgAction } from "./_shared";

const MAX_CSV_BYTES = 512_000;

/**
 * Group seat invitations (bulk paste or CSV upload) and seat revocation, for roles with the
 * 'groups' permission. Only the email addresses found are kept; other CSV columns are discarded.
 */
export const POST: APIRoute = (ctx) =>
  orgAction(ctx, { perm: "groups", back: "groups", limit: 40 }, async ({ user, org, body }) => {
    const pool = await getPool(String(body.pool ?? ""));
    if (!pool || pool.partner_id !== org.id) return { ok: false, message: "Group licence not found.", status: 404 };
    const action = String(body.action ?? "");

    if (action === "invite") {
      let text = typeof body.emails === "string" ? body.emails : Array.isArray(body.emails) ? body.emails.join("\n") : "";
      const file = body.csv;
      if (file && typeof file === "object" && "text" in file && (file as File).size > 0) {
        if ((file as File).size > MAX_CSV_BYTES) return { ok: false, message: "That file is too large. Upload at most 500 KB, or split it." };
        text += "\n" + (await (file as File).text());
      }
      const emails = parseEmails(text);
      const r = await inviteSeats(pool.id, emails, user.id);
      if (!r.ok) return { ok: false, message: r.error };
      const parts = [
        r.invited ? `${r.invited} invitation${r.invited === 1 ? "" : "s"} sent` : "",
        r.resent ? `${r.resent} re-sent` : "",
        r.skipped.length ? `${r.skipped.length} skipped (${r.skipped.slice(0, 3).map((s) => `${s.email}: ${s.reason}`).join("; ")}${r.skipped.length > 3 ? "; …" : ""})` : "",
      ].filter(Boolean);
      return { ok: r.invited + r.resent > 0, message: (parts.join(", ") || "Nobody was invited") + ".", data: { invited: r.invited, resent: r.resent, skipped: r.skipped.length } };
    }

    if (action === "revoke") {
      const r = await revokeSeat(String(body.seat ?? ""), pool.id, user.id);
      if (!r.ok) return { ok: false, message: r.error };
      return { ok: true, message: r.wasClaimed ? "Learner removed from the group. They keep their enrolment; you will no longer see their progress." : "Invitation withdrawn. The place has returned to the licence." };
    }
    return { ok: false, message: "Unknown action." };
  });
