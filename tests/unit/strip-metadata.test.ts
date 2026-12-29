import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { stripImageMetadata, stripJpeg, stripPng } from "../../src/scripts/strip-metadata";

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b: Buffer) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 0xff]! ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type: string, data: Buffer) => { const t = Buffer.from(type, "latin1"); const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const c = Buffer.alloc(4); c.writeUInt32BE(crc(Buffer.concat([t, data]))); return Buffer.concat([len, t, data, c]); };
const seg = (marker: number, data: Buffer) => Buffer.concat([Buffer.from([0xff, marker, (data.length + 2) >> 8, (data.length + 2) & 0xff]), data]);

function pngChunks(b: Uint8Array) {
  const out: string[] = []; const dv = new DataView(b.buffer, b.byteOffset, b.byteLength); let i = 8;
  while (i < b.length) { const len = dv.getUint32(i); out.push(String.fromCharCode(...b.subarray(i + 4, i + 8))); i += 12 + len; }
  return out;
}

describe("image metadata stripping", () => {
  it("removes EXIF, text, time and profile chunks from a PNG and keeps the image", () => {
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(1, 0); ihdr.writeUInt32BE(1, 4); ihdr[8] = 8; ihdr[9] = 2;
    const png = Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr),
      chunk("eXIf", Buffer.from("MM\0*GPS 51.5N")), chunk("tEXt", Buffer.from("Author\0Someone")), chunk("iTXt", Buffer.from("XML:com.adobe.xmp\0\0\0\0\0<x/>")),
      chunk("tIME", Buffer.alloc(7)), chunk("iCCP", Buffer.from("p\0\0x")), chunk("pHYs", Buffer.alloc(9)),
      chunk("IDAT", deflateSync(Buffer.from([0, 20, 38, 31]))), chunk("IEND", Buffer.alloc(0)),
    ]);
    const out = stripPng(png);
    expect(pngChunks(out)).toEqual(["IHDR", "IDAT", "IEND"]);
    expect(Buffer.from(out).includes("GPS")).toBe(false);
    expect(Buffer.from(out).includes("Someone")).toBe(false);
  });

  it("removes EXIF, XMP and comments from a JPEG and keeps the scan data", () => {
    const real = readFileSync("public/social/screens/desktop-dashboard.jpg");
    const exif = seg(0xe1, Buffer.from("Exif\0\0MM\0*GPS 51.5N Camera"));
    const com = seg(0xfe, Buffer.from("Comment by someone"));
    const jpeg = Buffer.concat([real.subarray(0, 2), exif, com, real.subarray(2)]);
    const out = Buffer.from(stripJpeg(jpeg));
    expect(out.includes("Exif")).toBe(false);
    expect(out.includes("someone")).toBe(false);
    expect(out[0]).toBe(0xff); expect(out[1]).toBe(0xd8);
    expect(out.subarray(-2)).toEqual(Buffer.from([0xff, 0xd9]));
    const scan = real.indexOf(Buffer.from([0xff, 0xda]));
    expect(out.subarray(out.indexOf(Buffer.from([0xff, 0xda])))).toEqual(real.subarray(scan));
  });

  it("leaves other data unchanged", () => {
    const b = new Uint8Array([1, 2, 3]);
    expect(stripImageMetadata(b)).toBe(b);
  });
});
