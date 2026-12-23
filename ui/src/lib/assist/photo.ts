/**
 * A photo for "Teil beschreiben": made small enough to send and drawn anew, so nothing of the file
 * goes along but the picture (a phone writes the place and time into it).
 */

export interface Photo {
  /** The picture itself, a JPEG as data URL. */
  url: string;
  width: number;
  height: number;
}

/** Longest side sent (px): figures written by hand stay readable, and no provider needs more. */
export const LONGEST = 2000;
/** Largest file opened (bytes). */
const LARGEST = 60 << 20;
const QUALITY = 0.85;

/** The size to draw a picture at: never larger than it is. */
export function fitted(width: number, height: number, longest = LONGEST): { width: number; height: number } {
  const k = Math.min(1, longest / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
}

/** The picture in base64, as the app core takes it. */
export const bytesOf = (p: Photo): string => p.url.slice(p.url.indexOf(',') + 1);

/** The first picture among files dropped, pasted or chosen. */
export const pictureIn = (files: FileList | null | undefined): File | null => [...(files ?? [])].find((f) => f.type.startsWith('image/')) ?? null;

/** Reads a picture; rejects what the browser cannot open (HEIC, a damaged file). */
export async function readPhoto(file: Blob): Promise<Photo> {
  if (file.size > LARGEST) throw new Error('too large');
  // Upright as the phone held it: the turn stands in the data that is left behind here.
  const picture = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    const { width, height } = fitted(picture.width, picture.height);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const c = canvas.getContext('2d');
    if (!c) throw new Error('no canvas');
    // A drawing with a clear background would turn black as JPEG.
    c.fillStyle = '#fff';
    c.fillRect(0, 0, width, height);
    c.imageSmoothingQuality = 'high';
    c.drawImage(picture, 0, 0, width, height);
    return { url: canvas.toDataURL('image/jpeg', QUALITY), width, height };
  } finally {
    picture.close();
  }
}
