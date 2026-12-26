import { describe, expect, it } from "vitest";
import { MIN_INDEXABLE_PROFILE_TEXT, profileIndexable, type PublicProfile } from "~/lib/server/directory";

const base: PublicProfile = { slug: "a-b", name: "A B", tier: "certified", years: 3, enquiry: true, priority: false, credentialId: "ALA-2026-AAAA-BBBB" };
const long = "x ".repeat(MIN_INDEXABLE_PROFILE_TEXT);

describe("directory profile indexing", () => {
  it("never indexes registered (free) profiles, however full", () => {
    expect(profileIndexable({ ...base, tier: "free", credentialId: undefined, bio: long })).toBe(false);
  });
  it("does not index certified profiles without substantial member-written text", () => {
    expect(profileIndexable({ ...base, headline: "Conveyancing assistant", bio: "Short bio." })).toBe(false);
  });
  it("indexes certified and active profiles with substantial text", () => {
    expect(profileIndexable({ ...base, bio: long })).toBe(true);
    expect(profileIndexable({ ...base, tier: "active", experienceSummary: long })).toBe(true);
  });
  it("counts employment summaries towards the threshold", () => {
    const summary = "y".repeat(MIN_INDEXABLE_PROFILE_TEXT);
    expect(profileIndexable({ ...base, employment: [{ role: "Assistant", organisation: "Firm", from: "2020", to: "", summary }] })).toBe(true);
  });
  it("requires a credential", () => {
    expect(profileIndexable({ ...base, credentialId: undefined, bio: long })).toBe(false);
  });
});
