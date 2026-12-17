import type { APIRoute } from "astro";
import { all, first, run } from "~/lib/server/db";
import { invite, ROLE_PERMISSIONS, type PartnerRole } from "~/lib/server/partners";
import { audit, clean, isValidEmail } from "~/lib/server/security";
import { orgAction } from "./_shared";

const ROLES = Object.keys(ROLE_PERMISSIONS) as PartnerRole[];
const isRole = (r: unknown): r is PartnerRole => typeof r === "string" && (ROLES as string[]).includes(r);

/**
 * Organisation team management (owners and administrators): invite, change role, remove, withdraw an invitation.
 * Only owners (or site administrators) can grant the owner role or change an owner; the last owner can
 * never be removed or demoted.
 */
export const POST: APIRoute = (ctx) =>
  orgAction(ctx, { perm: "team", back: "team", limit: 40 }, async ({ user, org, role, body }) => {
    const action = String(body.action ?? "");
    const isOwner = role === "owner";
    const owners = async () => (await first<{ n: number }>("SELECT COUNT(*) AS n FROM partner_members WHERE partner_id = ? AND role = 'owner'", org.id))?.n ?? 0;

    if (action === "invite") {
      const email = clean(body.email, 160).toLowerCase();
      const newRole = body.role;
      const name = clean(body.name, 80) || undefined;
      if (!isValidEmail(email)) return { ok: false, message: "Enter a valid email address." };
      if (!isRole(newRole)) return { ok: false, message: "Choose a role." };
      if (newRole === "owner" && !isOwner) return { ok: false, message: "Only an owner can invite another owner.", status: 403 };
      const already = await first("SELECT 1 FROM partner_members m JOIN users u ON u.id = m.user_id WHERE m.partner_id = ? AND u.email = ?", org.id, email);
      if (already) return { ok: false, message: "That person is already a member of this team. Change their role instead." };
      const pending = await all<{ id: string }>("SELECT id FROM partner_invites WHERE partner_id = ? AND email = ? AND accepted_at IS NULL AND expires_at > ?", org.id, email, Date.now());
      if (pending.length >= 3) return { ok: false, message: "This address already has several pending invitations." };
      await invite(org.id, email, newRole, user.id, name);
      return { ok: true, message: `Invitation sent to ${email}.` };
    }

    if (action === "withdraw") {
      const id = String(body.invite ?? "");
      const inv = await first<{ role: string }>("SELECT role FROM partner_invites WHERE id = ? AND partner_id = ? AND accepted_at IS NULL", id, org.id);
      if (!inv) return { ok: false, message: "Invitation not found.", status: 404 };
      if (inv.role === "owner" && !isOwner) return { ok: false, message: "Only an owner can withdraw an owner invitation.", status: 403 };
      await run("UPDATE partner_invites SET expires_at = ? WHERE id = ?", Date.now() - 1, id);
      await audit(user.id, "partner.invite_withdrawn", org.id, { invite: id });
      return { ok: true, message: "Invitation withdrawn." };
    }

    const target = String(body.user ?? "");
    const member = await first<{ role: PartnerRole; name: string }>("SELECT m.role, u.name FROM partner_members m JOIN users u ON u.id = m.user_id WHERE m.partner_id = ? AND m.user_id = ?", org.id, target);
    if (!member) return { ok: false, message: "Team member not found.", status: 404 };

    if (action === "role") {
      const newRole = body.role;
      if (!isRole(newRole)) return { ok: false, message: "Choose a role." };
      if (target === user.id) return { ok: false, message: "You cannot change your own role. Ask another owner or administrator." };
      if ((member.role === "owner" || newRole === "owner") && !isOwner) return { ok: false, message: "Only an owner can grant or change the owner role.", status: 403 };
      if (member.role === "owner" && newRole !== "owner" && (await owners()) <= 1) return { ok: false, message: "An organisation must keep at least one owner." };
      await run("UPDATE partner_members SET role = ? WHERE partner_id = ? AND user_id = ?", newRole, org.id, target);
      await audit(user.id, "partner.role_change", org.id, { user: target, from: member.role, to: newRole });
      return { ok: true, message: `${member.name} is now ${newRole === "admin" ? "an administrator" : `a${/^[aeiou]/.test(newRole) ? "n" : ""} ${newRole.replace("-", " ")}`}.` };
    }

    if (action === "remove") {
      if (member.role === "owner" && !isOwner) return { ok: false, message: "Only an owner can remove an owner.", status: 403 };
      if (member.role === "owner" && (await owners()) <= 1) return { ok: false, message: "You cannot remove the last owner. Add another owner first." };
      await run("DELETE FROM partner_members WHERE partner_id = ? AND user_id = ?", org.id, target);
      await audit(user.id, "partner.member_removed", org.id, { user: target, role: member.role });
      return { ok: true, message: target === user.id ? "You have left the organisation." : `${member.name} has been removed from the team.` };
    }
    return { ok: false, message: "Unknown action." };
  });
