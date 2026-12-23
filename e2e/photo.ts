import type { Page } from '@playwright/test';

/** A picture as a phone writes it: a JPEG with its place and time in the EXIF part. */
export async function phonePhoto(page: Page): Promise<Buffer> {
  const plain = await page.screenshot({ type: 'jpeg', quality: 60 });
  const exif = Buffer.from('Exif\0\0MM\0*GPS 48.2 16.3', 'latin1');
  const head = Buffer.from([0xff, 0xe1, 0, exif.length + 2]);
  return Buffer.concat([plain.subarray(0, 2), head, exif, plain.subarray(2)]);
}
