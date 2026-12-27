/** A photo as the marks and edges are looked for in it: its pixels, and what the file says about the lens. */

export interface Pixels {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  /** Focal length against the longer side; 0 if the file does not say. */
  lens: number;
}

/** Longest side read (px): more shows no finer edge, only noise. */
const LONGEST = 3000;
/** Largest file opened (bytes). */
const LARGEST = 60 << 20;

/** Focal length as on 35 mm film, against its longer side, from a JPEG's EXIF part; 0 without one. */
export function lensOf(bytes: ArrayBuffer): number {
  const d = new DataView(bytes);
  try {
    if (d.getUint16(0) !== 0xffd8) return 0;
    let at = 2;
    while (d.getUint8(at) === 0xff && d.getUint8(at + 1) !== 0xda) {
      const size = d.getUint16(at + 2);
      // "Exif"
      if (d.getUint8(at + 1) === 0xe1 && d.getUint32(at + 4) === 0x45786966) return film(new DataView(bytes, at + 10, size - 8)) / 36;
      at += 2 + size;
    }
  } catch {
    // Cut off or damaged: nothing said.
  }
  return 0;
}

function film(d: DataView): number {
  const little = d.getUint16(0) === 0x4949;
  const find = (at: number, tag: number): number | null => {
    for (let i = d.getUint16(at, little); i > 0; i--) {
      const e = at + 2 + (i - 1) * 12;
      if (d.getUint16(e, little) === tag) return e + 8;
    }
    return null;
  };
  const more = find(d.getUint32(4, little), 0x8769);
  const mm = more === null ? null : find(d.getUint32(more, little), 0xa405);
  return mm === null ? 0 : d.getUint16(mm, little);
}

/** Rejects what the browser cannot open (HEIC, a damaged file). */
export async function readPixels(file: Blob): Promise<Pixels> {
  if (file.size > LARGEST) throw new Error('too large');
  const lens = lensOf(await file.slice(0, 256 << 10).arrayBuffer());
  const picture = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    const k = Math.min(1, LONGEST / Math.max(picture.width, picture.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(picture.width * k));
    canvas.height = Math.max(1, Math.round(picture.height * k));
    const c = canvas.getContext('2d', { willReadFrequently: true });
    if (!c) throw new Error('no canvas');
    c.fillStyle = '#fff';
    c.fillRect(0, 0, canvas.width, canvas.height);
    c.imageSmoothingQuality = 'high';
    c.drawImage(picture, 0, 0, canvas.width, canvas.height);
    return { rgba: c.getImageData(0, 0, canvas.width, canvas.height).data, width: canvas.width, height: canvas.height, lens };
  } finally {
    picture.close();
  }
}

/** Pixels as a picture the page can show: a JPEG as data URL, at most `longest` a side. */
export function pictureOf(rgba: Uint8Array | Uint8ClampedArray, width: number, height: number, longest = Infinity): string {
  const full = document.createElement('canvas');
  full.width = width;
  full.height = height;
  full.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(rgba), width, height), 0, 0);
  const k = Math.min(1, longest / Math.max(width, height));
  if (k === 1) return full.toDataURL('image/jpeg', 0.85);
  const small = document.createElement('canvas');
  small.width = Math.round(width * k);
  small.height = Math.round(height * k);
  const c = small.getContext('2d')!;
  c.imageSmoothingQuality = 'high';
  c.drawImage(full, 0, 0, small.width, small.height);
  return small.toDataURL('image/jpeg', 0.85);
}
