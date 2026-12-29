/**
 * Removes metadata from exported images before download: EXIF, XMP, IPTC, comments, text chunks,
 * timestamps and colour profiles. Only what is needed to display the image is kept.
 * PNG: IHDR, PLTE, tRNS, IDAT, IEND. JPEG: every segment except APP1–APP15 and COM (APP0/JFIF is kept).
 */
const PNG_SIG = [137, 80, 78, 71, 13, 10, 26, 10];
const PNG_KEEP = new Set(["IHDR", "PLTE", "tRNS", "IDAT", "IEND"]);

export function isPng(b: Uint8Array) { return PNG_SIG.every((v, i) => b[i] === v); }
export function isJpeg(b: Uint8Array) { return b[0] === 0xff && b[1] === 0xd8; }

export function stripPng(b: Uint8Array): Uint8Array {
  const parts: Uint8Array[] = [b.subarray(0, 8)];
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let i = 8;
  while (i + 12 <= b.length) {
    const len = dv.getUint32(i);
    const type = String.fromCharCode(b[i + 4]!, b[i + 5]!, b[i + 6]!, b[i + 7]!);
    const end = i + 12 + len;
    if (end > b.length) throw new Error("Malformed PNG");
    if (PNG_KEEP.has(type)) parts.push(b.subarray(i, end));
    i = end;
    if (type === "IEND") break;
  }
  return concat(parts);
}

export function stripJpeg(b: Uint8Array): Uint8Array {
  const parts: Uint8Array[] = [b.subarray(0, 2)];
  let i = 2;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) throw new Error("Malformed JPEG");
    const m = b[i + 1]!;
    if (m === 0xff) { i++; continue; } // fill byte
    if (m === 0xda) { parts.push(b.subarray(i)); return concat(parts); } // start of scan: image data to the end
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { parts.push(b.subarray(i, i + 2)); i += 2; continue; }
    const len = (b[i + 2]! << 8) | b[i + 3]!;
    const end = i + 2 + len;
    const drop = (m >= 0xe1 && m <= 0xef) || m === 0xfe;
    if (!drop) parts.push(b.subarray(i, end));
    i = end;
  }
  return concat(parts);
}

/** Strips PNG or JPEG bytes; other data is returned unchanged. */
export function stripImageMetadata(b: Uint8Array): Uint8Array {
  return isPng(b) ? stripPng(b) : isJpeg(b) ? stripJpeg(b) : b;
}

function concat(parts: Uint8Array[]) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
