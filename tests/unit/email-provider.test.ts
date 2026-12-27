import { describe, it, expect } from "vitest";
import { parseFrom, sendViaCloudflare } from "~/lib/server/email";

const r = { subject: "Sign in", html: "<p>Hi</p>", text: "Hi" };

describe("Cloudflare Email Service sender", () => {
  it("splits a display name from the address", () => {
    expect(parseFrom("Academy of Legal Assistants <hello@academyoflegalassistants.com>")).toEqual({ name: "Academy of Legal Assistants", email: "hello@academyoflegalassistants.com" });
    expect(parseFrom("hello@academyoflegalassistants.com")).toBe("hello@academyoflegalassistants.com");
  });

  it("sends through the binding with unsubscribe headers and reports the message id", async () => {
    let sent: Record<string, any> = {};
    const env: any = { EMAIL_FROM: "Academy of Legal Assistants <hello@academyoflegalassistants.com>", EMAIL: { send: async (m: any) => { sent = m; return { messageId: "m-1" }; } } };
    const out = await sendViaCloudflare(env, "a@example.com", r, { "List-Unsubscribe": "<https://academyoflegalassistants.com/unsubscribe?t=x>" });
    expect(out).toEqual({ ok: true, id: "m-1", error: "" });
    expect(sent.from).toEqual({ name: "Academy of Legal Assistants", email: "hello@academyoflegalassistants.com" });
    expect(sent.to).toBe("a@example.com");
    expect(sent.headers["List-Unsubscribe"]).toContain("https://");
  });

  it("returns the error code when the binding refuses (e.g. daily limit)", async () => {
    const env: any = { EMAIL_FROM: "hello@academyoflegalassistants.com", EMAIL: { send: async () => { throw Object.assign(new Error("limit"), { code: "E_DAILY_LIMIT_EXCEEDED" }); } } };
    const out = await sendViaCloudflare(env, "a@example.com", r);
    expect(out.ok).toBe(false);
    expect(out.error).toContain("E_DAILY_LIMIT_EXCEEDED");
  });
});
