/** Reads type, size and EXIF orientation from a file's first bytes, without decoding it. */
export type ImageType = 'png' | 'jpeg' | 'webp';
export interface ImageHeader {
  type: ImageType;
  /** As stored in the file, before EXIF rotation. */
  width: number;
  height: number;
  /** 1 to 8. */
  orientation: number;
}

const ascii = (b: Uint8Array, at: number, n: number): string => String.fromCharCode(...b.subarray(at, at + n));

/** The real type, whatever the file is called. Null if it isn't one we support. */
export function sniffType(b: Uint8Array): ImageType | null {
  if (b[0] === 0x89 && ascii(b, 1, 3) === 'PNG') return 'png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return 'webp';
  return null;
}

/** Names common formats that browsers can't open, for a more useful message. */
export function nameUnsupported(b: Uint8Array): string | null {
  const box = ascii(b, 4, 8);
  if (/^ftyp(heic|heix|hevc|mif1|msf1)/.test(box)) return 'HEIC';
  if (/^ftypavi[fs]/.test(box)) return 'AVIF';
  if (ascii(b, 0, 4) === '%PDF') return 'PDF';
  if (/^GIF8/.test(ascii(b, 0, 4))) return 'GIF';
  if (/^(II\*\0|MM\0\*)/.test(ascii(b, 0, 4))) return 'TIFF';
  if (ascii(b, 0, 2) === 'BM') return 'BMP';
  return null;
}

function exifOrientation(v: DataView, start: number, end: number): number {
  const little = v.getUint16(start) === 0x4949;
  const ifd = start + v.getUint32(start + 4, little);
  if (ifd + 2 > end) return 1;
  const count = v.getUint16(ifd, little);
  for (let i = 0; i < count; i++) {
    const at = ifd + 2 + i * 12;
    if (at + 12 > end) break;
    if (v.getUint16(at, little) === 0x0112) {
      const o = v.getUint16(at + 8, little);
      return o >= 1 && o <= 8 ? o : 1;
    }
  }
  return 1;
}

function jpeg(b: Uint8Array, v: DataView): ImageHeader | null {
  let orientation = 1;
  for (let at = 2; at + 9 < b.length; ) {
    if (b[at] !== 0xff) return null;
    const marker = b[at + 1]!;
    if (marker === 0xff) {
      at++;
      continue;
    }
    const length = v.getUint16(at + 2);
    if (marker === 0xe1 && ascii(b, at + 4, 4) === 'Exif' && at + 2 + length <= b.length) {
      orientation = exifOrientation(v, at + 10, at + 2 + length);
    }
    // Start-of-frame markers carry the size. C4, C8 and CC are other things.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { type: 'jpeg', height: v.getUint16(at + 5), width: v.getUint16(at + 7), orientation };
    }
    at += 2 + length;
  }
  return null;
}

function webp(b: Uint8Array, v: DataView): ImageHeader | null {
  const kind = ascii(b, 12, 4);
  const size = (width: number, height: number): ImageHeader => ({ type: 'webp', width, height, orientation: 1 });
  if (kind === 'VP8X') return size(1 + (v.getUint32(24, true) & 0xffffff), 1 + (v.getUint32(26, true) >>> 8));
  if (kind === 'VP8L') {
    const bits = v.getUint32(21, true);
    return size((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
  }
  if (kind === 'VP8 ') return size(v.getUint16(26, true) & 0x3fff, v.getUint16(28, true) & 0x3fff);
  return null;
}

/** Null if the header is damaged or the size isn't in the bytes given. */
export function readHeader(b: Uint8Array): ImageHeader | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  try {
    switch (sniffType(b)) {
      case 'png':
        return { type: 'png', width: v.getUint32(16), height: v.getUint32(20), orientation: 1 };
      case 'jpeg':
        return jpeg(b, v);
      case 'webp':
        return webp(b, v);
      default:
        return null;
    }
  } catch {
    return null; // ran off the end of a truncated file
  }
}
