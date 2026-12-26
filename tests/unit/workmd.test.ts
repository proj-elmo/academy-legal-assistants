import { describe, it, expect } from "vitest";
import { md, mdInline } from "~/lib/web/workmd";

describe("course Markdown links", () => {
  it("neutralises javascript: and data: links but keeps web, internal and mail links", () => {
    for (const f of [md, mdInline]) {
      expect(f("[x](javascript:alert(1))")).not.toMatch(/javascript:/i);
      expect(f("[x](JaVaScRiPt:alert(1))")).not.toMatch(/javascript:/i);
      expect(f("[x](data:text/html,hi)")).not.toMatch(/data:/i);
      expect(f("[a](https://example.com) [b](/learn) [c](#top) [d](mailto:a@example.com)")).toMatch(/href="https:\/\/example.com".*href="\/learn".*href="#top".*href="mailto:a@example.com"/s);
    }
  });
});
