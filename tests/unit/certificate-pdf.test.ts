import { it, expect, vi } from "vitest";
vi.mock("~/lib/server/env", () => ({ getEnv: () => ({}), appUrl: (p: string) => "https://academyoflegalassistants.com" + p }));

it("certificate PDF embeds Gill Sans Nova with a ToUnicode map and no fontkit", async () => {
  const { certificatePdf } = await import("~/lib/server/certification");
  const bytes = await certificatePdf({ credential_id: "ALA-TEST-1234", holder_name: "Zoë O’Brien", issued_at: Date.UTC(2026, 11, 17) });
  const { PDFDocument, PDFDict, PDFName } = await import("pdf-lib");
  type Dict = import("pdf-lib").PDFDict;
  const doc = await PDFDocument.load(bytes);
  const fonts = doc.context.enumerateIndirectObjects()
    .map(([, o]) => o).filter((o): o is Dict => o instanceof PDFDict && o.get(PDFName.of("Subtype")) === PDFName.of("Type0"));
  const names = fonts.map((f) => String(f.get(PDFName.of("BaseFont"))));
  expect(names.some((n) => /GillSansNova-Book/.test(n))).toBe(true);
  expect(names.some((n) => /GillSansNova-SemiBold/.test(n))).toBe(true);
  expect(fonts.every((f) => f.has(PDFName.of("ToUnicode")))).toBe(true);
  expect(names.some((n) => /Helvetica|Times/.test(n))).toBe(false);
});
