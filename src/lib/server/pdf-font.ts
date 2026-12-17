/**
 * Embeds a pre-subset TrueType font into a pdf-lib document without fontkit.
 *
 * fontkit adds roughly 340 KB (gzipped) to the Worker just to read glyph ids and advances.
 * scripts/build-brand-fonts.py now computes those at build time (PdfFontMetrics), so at runtime
 * we only write the PDF objects: a Type0 font with Identity-H encoding, a CIDFontType2 descendant
 * whose CIDs are the glyph ids, the font file, widths and a ToUnicode map (copy/search works).
 * No kerning or ligatures are applied: the certificate's short lines read correctly without them.
 */
import { CustomFontEmbedder, PDFDocument, PDFFont, PDFHexString, PDFString, type PDFRef } from "pdf-lib";
import type { PdfFontMetrics } from "./brand-fonts";

const hex4 = (n: number) => n.toString(16).padStart(4, "0").toUpperCase();

class BrandFontEmbedder {
  readonly fontName: string;
  readonly customName = undefined;
  readonly font: { characterSet: number[] };
  private readonly scale: number;
  private readonly used = new Map<number, number>(); // glyph id -> code point

  constructor(private readonly data: Uint8Array, private readonly m: PdfFontMetrics, name: string) {
    this.fontName = name;
    this.scale = 1000 / m.unitsPerEm;
    this.font = { characterSet: Object.keys(m.cmap).map(Number) };
  }

  private glyph(cp: number): [number, number] {
    return this.m.cmap[String(cp)] ?? [0, this.m.notdefWidth];
  }

  encodeText(text: string) {
    let out = "";
    for (const ch of text) {
      const cp = ch.codePointAt(0)!;
      const [gid] = this.glyph(cp);
      if (gid && !this.used.has(gid)) this.used.set(gid, cp);
      out += hex4(gid);
    }
    return PDFHexString.of(out);
  }

  widthOfTextAtSize(text: string, size: number) {
    let w = 0;
    for (const ch of text) w += this.glyph(ch.codePointAt(0)!)[1];
    return (w * this.scale * size) / 1000;
  }

  heightOfFontAtSize(size: number, options: { descender?: boolean } = {}) {
    const { ascent, descent } = this.m;
    let h = (ascent - descent) * this.scale;
    if (options.descender === false) h -= Math.abs(descent) * this.scale;
    return (h / 1000) * size;
  }

  sizeOfFontAtHeight(height: number) {
    return (1000 * height) / ((this.m.ascent - this.m.descent) * this.scale);
  }

  async embedIntoContext(context: PDFDocument["context"], ref?: PDFRef) {
    const s = this.scale;
    const base = context.addRandomSuffix(this.fontName);
    const fontFile = context.flateStream(this.data, { Length1: this.data.length });
    const [x0, y0, x1, y1] = this.m.bbox;
    const descriptor = context.obj({
      Type: "FontDescriptor",
      FontName: base,
      Flags: 32, // non-symbolic
      FontBBox: [x0 * s, y0 * s, x1 * s, y1 * s],
      ItalicAngle: 0,
      Ascent: this.m.ascent * s,
      Descent: this.m.descent * s,
      CapHeight: (this.m.capHeight || this.m.ascent) * s,
      XHeight: this.m.xHeight * s,
      StemV: 0,
      FontFile2: context.register(fontFile),
    });
    // Widths for every glyph in the subset font: [gid [w]] pairs.
    const widths: (number | number[])[] = [];
    for (const [gid, adv] of Object.values(this.m.cmap)) widths.push(gid, [Math.round(adv * s)]);
    const cidFont = context.obj({
      Type: "Font",
      Subtype: "CIDFontType2",
      BaseFont: base,
      CIDSystemInfo: { Registry: PDFString.of("Adobe"), Ordering: PDFString.of("Identity"), Supplement: 0 },
      FontDescriptor: context.register(descriptor),
      W: widths,
      DW: Math.round(this.m.notdefWidth * s),
      CIDToGIDMap: "Identity",
    });
    const pairs = [...this.used.entries()].sort((a, b) => a[0] - b[0]);
    const lines: string[] = [];
    for (let i = 0; i < pairs.length; i += 100) {
      const chunk = pairs.slice(i, i + 100);
      lines.push(`${chunk.length} beginbfchar`, ...chunk.map(([g, cp]) => `<${hex4(g)}> <${utf16(cp)}>`), "endbfchar");
    }
    const cmap = [
      "/CIDInit /ProcSet findresource begin", "12 dict begin", "begincmap",
      "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def",
      "/CMapName /Adobe-Identity-UCS def", "/CMapType 2 def",
      "1 begincodespacerange", "<0000><FFFF>", "endcodespacerange",
      ...lines, "endcmap", "CMapName currentdict /CMap defineresource pop", "end", "end",
    ].join("\n");
    const toUnicode = context.flateStream(new TextEncoder().encode(cmap));
    const fontDict = context.obj({
      Type: "Font",
      Subtype: "Type0",
      BaseFont: base,
      Encoding: "Identity-H",
      DescendantFonts: [context.register(cidFont)],
      ToUnicode: context.register(toUnicode),
    });
    if (ref) { context.assign(ref, fontDict); return ref; }
    return context.register(fontDict);
  }
}

// pdf-lib only accepts its own embedder types; ours overrides every method it calls.
Object.setPrototypeOf(BrandFontEmbedder.prototype, CustomFontEmbedder.prototype);

function utf16(cp: number): string {
  if (cp < 0x10000) return hex4(cp);
  const v = cp - 0x10000;
  return hex4(0xd800 + (v >> 10)) + hex4(0xdc00 + (v & 0x3ff));
}

/** Adds the font to the document; it is written into the file when the document is saved. */
export function embedBrandFont(pdf: PDFDocument, data: Uint8Array, metrics: PdfFontMetrics, name: string): PDFFont {
  const font = PDFFont.of(pdf.context.nextRef(), pdf, new BrandFontEmbedder(data, metrics, name) as never);
  (pdf as unknown as { fonts: PDFFont[] }).fonts.push(font);
  return font;
}

