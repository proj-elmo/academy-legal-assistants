import type { APIRoute } from "astro";
import { apiAdmin, readBody } from "~/lib/web/http";
import { audit, isValidEmail, rateLimit } from "~/lib/server/security";
import { backTo, Invalid } from "~/lib/server/admin";
import { sendEmail } from "~/lib/server/email";
import { FLOWS, adminSteps, flowVars, resetStep, setFlowEnabled, stepEmailData, StepInputError, type FlowId } from "~/lib/server/flows";

/** Email flows: switch a flow on or off; reset and test steps (editing is on the step page). All audited. */
export const POST: APIRoute = async (ctx) => {
  const me = apiAdmin(ctx);
  if (me instanceof Response) return me;
  const b = await readBody(ctx.request);
  b._back = "/admin/email-marketing/flows";
  try {
    const flow = String(b.flow ?? "") as FlowId;
    if (!(flow in FLOWS)) throw new Invalid("Unknown flow.");
    if (b.action === "enable" || b.action === "disable") {
      const on = b.action === "enable";
      await setFlowEnabled(flow, on, me.id);
      await audit(me.id, on ? "flow.enabled" : "flow.disabled", flow, {}, ctx.request);
      return backTo(ctx, b, on ? "Flow switched on. Due steps go out with the next hourly run." : "Flow switched off. Nothing more is sent until it is switched on again.");
    }
    const key = String(b.key ?? "");
    const stepPage = `/admin/email-marketing/flows/${encodeURIComponent(key)}`;
    if (b.action === "reset") {
      const r = await resetStep(flow, key);
      if (!r) throw new Invalid("This step has not been edited.");
      await audit(me.id, r === "deleted" ? "flow.step_deleted" : "flow.step_reset", `${flow}/${key}`, {}, ctx.request);
      if (r === "reset") b._back = stepPage;
      return backTo(ctx, b, r === "deleted" ? "Step deleted." : "Step reset to its original wording and day.");
    }
    if (b.action === "test") {
      if (b.from === "step") b._back = stepPage;
      const step = (await adminSteps(flow)).find((s) => s.key === key);
      if (!step) throw new Invalid("Step not found.");
      const raw = String(b.to ?? "").trim();
      const list = raw ? [...new Set(raw.split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean))] : [me.email];
      if (list.length > 5) throw new Invalid("Send a test to at most 5 addresses at a time.");
      const bad = list.filter((x) => !isValidEmail(x));
      if (bad.length) throw new Invalid(`Not a valid email address: ${bad.join(", ")}`);
      for (let k = 0; k < list.length; k++) if (!(await rateLimit(`nl-test:${me.id}`, 20, 3600))) throw new Invalid("Test send limit reached (20 test emails an hour).");
      const name = typeof b.test_name === "string" && b.test_name.trim() ? b.test_name.trim().slice(0, 60) : me.name;
      const data = stepEmailData(step, await flowVars(), name);
      const results: string[] = [];
      for (const to of list) results.push(`${to} (${(await sendEmail("flow-registered", to, data, null, { adminTest: true })).status})`);
      await audit(me.id, "flow.test_sent", `${flow}/${step.key}`, { to: list }, ctx.request);
      return backTo(ctx, b, `Test of "${data.subject}" sent to ${results.join(", ")}.`, results.some((x) => /\((suppressed|failed)\)$/.test(x)) ? "bad" : "ok");
    }
    throw new Invalid("Unknown action.");
  } catch (ex) {
    if (ex instanceof Invalid || ex instanceof StepInputError) return backTo(ctx, b, ex.message, "bad");
    throw ex;
  }
};
