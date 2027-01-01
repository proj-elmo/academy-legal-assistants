import { describe, it, expect } from "vitest";
import { parseServiceAccount, pemToDer, signedAssertion, sealToken, openToken, GSC_SCOPE } from "~/lib/server/search-console";

async function testKey() {
  const kp = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
  const der = new Uint8Array(await crypto.subtle.exportKey("pkcs8", kp.privateKey));
  const b64 = btoa(String.fromCharCode(...der)).replace(/(.{64})/g, "$1\n");
  return { kp, pem: `-----BEGIN PRIVATE KEY-----\n${b64}\n-----END PRIVATE KEY-----\n` };
}
const fromB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));

describe("Search Console service account", () => {
  it("accepts a service account key file and rejects anything else", async () => {
    const { pem } = await testKey();
    expect(parseServiceAccount(JSON.stringify({ type: "service_account", client_email: "sync@example.iam.gserviceaccount.com", private_key: pem }))?.client_email).toBe("sync@example.iam.gserviceaccount.com");
    expect(parseServiceAccount("not json")).toBeNull();
    expect(parseServiceAccount(JSON.stringify({ client_email: "x" }))).toBeNull();
    expect(parseServiceAccount(undefined)).toBeNull();
  });

  it("reads keys pasted with literal \\n sequences", async () => {
    const { pem } = await testKey();
    expect(pemToDer(pem.replace(/\n/g, "\\n")).byteLength).toBe(pemToDer(pem).byteLength);
  });

  it("signs a read-only JWT assertion that verifies with the public key", async () => {
    const { kp, pem } = await testKey();
    const jwt = await signedAssertion({ client_email: "sync@example.iam.gserviceaccount.com", private_key: pem }, Date.UTC(2027, 0, 1));
    const [h, c, sig] = jwt.split(".");
    expect(JSON.parse(new TextDecoder().decode(fromB64url(h!)))).toEqual({ alg: "RS256", typ: "JWT" });
    const claims = JSON.parse(new TextDecoder().decode(fromB64url(c!)));
    expect(claims).toMatchObject({ iss: "sync@example.iam.gserviceaccount.com", scope: GSC_SCOPE, aud: "https://oauth2.googleapis.com/token" });
    expect(claims.exp - claims.iat).toBe(3600);
    expect(GSC_SCOPE).toMatch(/readonly$/);
    const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", kp.publicKey, fromB64url(sig!), new TextEncoder().encode(`${h}.${c}`));
    expect(ok).toBe(true);
  });
});

describe("Search Console Google account connection", () => {
  it("keeps the refresh token encrypted and readable only with the same client secret", async () => {
    const sealed = await sealToken("1//refresh-token-value", "client-secret-a");
    expect(sealed).not.toContain("refresh-token-value");
    expect(await openToken(sealed, "client-secret-a")).toBe("1//refresh-token-value");
    expect(await openToken(sealed, "client-secret-b")).toBeNull();
    expect(await sealToken("1//refresh-token-value", "client-secret-a")).not.toBe(sealed);
  });
});
