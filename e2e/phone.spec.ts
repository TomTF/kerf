/** "Vom Handy": the QR code and what comes in (`window.kerfPhone`, a stand-in), and the page on the phone itself. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { phonePhoto } from './photo';
import { button, expect, test, view } from './steps';

type Sent = { kind: 'seen' } | { kind: 'sent'; photo: string | null; text: string };
const phone = (page: Page, e: Sent) => page.evaluate((e) => (window as unknown as { kerfPhone(e: unknown): void }).kerfPhone(e), e);

async function describePart(page: Page, query = '') {
  await page.goto(`/?ai=ready${query}`);
  await view(page, 'Zeichnen');
  await button(page, 'Skizze').click();
  await button(page, /^Teil beschreiben/).click();
}
const words = (page: Page) => page.getByRole('textbox', { name: 'Teil beschreiben' });
const photo = (page: Page) => page.getByRole('img', { name: 'Foto zum Teil' });

test('scanned, photographed, sent: photo and words stand in the description', async ({ page }) => {
  await describePart(page);
  await words(page).fill('Platte für den Halter');
  await button(page, 'Vom Handy').click();
  await expect(page.getByRole('img', { name: 'QR-Code für das Handy' })).toBeVisible();
  await expect(page.getByText('Mit der Handykamera scannen')).toBeVisible();
  // Nobody comes: what may be in the way.
  await page.clock.runFor(21_000);
  await expect(page.getByText('Noch kein Handy da')).toBeVisible();
  await phone(page, { kind: 'seen' });
  await expect(page.getByText('Handy ist da')).toBeVisible();
  await phone(page, { kind: 'sent', photo: (await phonePhoto(page)).toString('base64'), text: 'Löcher für M8' });
  await expect(photo(page)).toBeVisible();
  await expect(words(page)).toHaveValue('Platte für den Halter\nLöcher für M8');
  await expect(page.getByRole('img', { name: 'QR-Code für das Handy' })).toBeHidden();
  await button(page, 'Vorschlag zeichnen').click();
  await page.clock.runFor(1000);
  await expect(page.getByText('Vom Foto gelesen')).toBeVisible();
});

test('elsewhere in Kerf a photo only says that it is there, and never replaces one', async ({ page }) => {
  await describePart(page);
  const jpeg = (await phonePhoto(page)).toString('base64');
  await view(page, 'Schneiden');
  await phone(page, { kind: 'sent', photo: jpeg, text: '' });
  await expect(page.getByRole('status').getByText('Foto vom Handy ist da.')).toBeVisible();
  await expect(photo(page)).toBeHidden();
  // Words sent after it leave it where it is.
  await phone(page, { kind: 'sent', photo: null, text: 'Aus 3 mm' });
  await expect(page.getByRole('button', { name: /^Zeichnen.*Foto vom Handy ist da/ })).toBeVisible();
  await button(page, 'Ansehen').click();
  await expect(photo(page)).toBeVisible();
  await expect(words(page)).toHaveValue('Aus 3 mm');
  await words(page).fill('');
  const first = await photo(page).getAttribute('src');
  // Another one while the first is in use.
  const other = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = c.height = 40;
    return c.toDataURL('image/jpeg').split(',')[1]!;
  });
  await phone(page, { kind: 'sent', photo: other, text: '' });
  await expect(page.getByText('Neues Foto vom Handy')).toBeVisible();
  expect(await photo(page).getAttribute('src')).toBe(first);
  // Words after it join it, they do not push it out.
  await phone(page, { kind: 'sent', photo: null, text: 'Löcher für M8' });
  await button(page, 'Ersetzen').click();
  await expect(photo(page)).not.toHaveAttribute('src', first!);
  await expect(words(page)).toHaveValue('Löcher für M8');
  await page.locator('.notice').getByRole('button', { name: 'Rückgängig' }).click();
  await expect(photo(page)).toHaveAttribute('src', first!);
  await expect(words(page)).toHaveValue('');
  await button(page, 'Neues Foto verwerfen').click();
  await expect(page.getByText('Neues Foto vom Handy')).toBeHidden();
  // While a proposal is looked at, it waits.
  await button(page, 'Vorschlag zeichnen').click();
  await page.clock.runFor(1000);
  await phone(page, { kind: 'sent', photo: 'bm8=', text: '' });
  await expect(page.getByText('Das Foto vom Handy lässt sich nicht öffnen.')).toBeVisible();
  await phone(page, { kind: 'sent', photo: jpeg, text: '' });
  await expect(page.getByText('Es wartet unter „Teil beschreiben“.')).toBeVisible();
  await expect(page.getByText('Vom Foto gelesen')).toBeVisible();
});

test('without a network there is no code; a paired phone can be uncoupled', async ({ page }) => {
  await describePart(page, '&phone=offline');
  await button(page, 'Vom Handy').click();
  await expect(page.getByText('Dieser Rechner ist mit keinem Netzwerk verbunden.')).toBeVisible();
  await button(page, 'Zurück').click();
  await expect(page.getByText('Dieser Rechner ist mit keinem Netzwerk verbunden.')).toBeHidden();

  await describePart(page, '&phone=paired');
  await button(page, 'Vom Handy').click();
  await expect(page.getByText('Dein Handy ist schon gekoppelt')).toBeVisible();
  await view(page, 'Optionen');
  await button(page, /^Schnittstellen/).click();
  await button(page, /^Handy/).click();
  await button(page, 'Entkoppeln ›').click();
  await button(page, 'Entkoppeln').click();
  await expect(page.getByText('Gekoppelt', { exact: true })).toBeHidden();
});

/** The page as crates/kerf-phone serves it; `answer`: what Kerf says to a request, null for nobody there. */
async function servePage(page: Page, answer: (path: string) => number | null) {
  const got: { key?: string; photo: string | null; text: string }[] = [];
  const dir = join(import.meta.dirname, '../crates/kerf-phone/page');
  await page.route('http://kerf.test/**', async (route) => {
    const path = new URL(route.request().url()).pathname.slice(1) || 'index.html';
    if (path !== 'hello' && path !== 'send') {
      const type = { html: 'text/html; charset=utf-8', css: 'text/css', js: 'text/javascript', png: 'image/png' }[path.split('.')[1]!];
      const body = readFileSync(join(dir, path));
      return route.fulfill({ contentType: type, body: path === 'index.html' ? body.toString().replace('{{lang}}', 'de') : body });
    }
    const status = answer(path);
    if (status === null) return route.abort();
    if (path === 'send' && status === 204) got.push({ key: route.request().headers()['x-kerf-key'], ...route.request().postDataJSON() });
    return route.fulfill({ status });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('http://kerf.test/#abc');
  return got;
}

test('the page on the phone: a photo and words go to Kerf, the place in the file does not', async ({ page }) => {
  await page.goto('/');
  const file = { name: 'a.jpg', mimeType: 'image/jpeg', buffer: await phonePhoto(page) };
  const got = await servePage(page, () => 204);
  await expect(page.getByText('Verbunden', { exact: true })).toBeVisible();
  await expect(button(page, 'Senden')).toBeDisabled();
  await page.locator('#from-camera').setInputFiles(file);
  await expect(page.getByRole('img', { name: 'Dein Foto' })).toBeVisible();
  await page.getByLabel('Was das Foto nicht sagt').fill('Löcher für M8');
  await button(page, 'Senden').click();
  await expect(page.getByText('In Kerf angekommen')).toBeVisible();
  expect(got).toHaveLength(1);
  expect(got[0]).toMatchObject({ key: 'abc', text: 'Löcher für M8' });
  const bytes = Buffer.from(got[0]!.photo!, 'base64');
  expect(bytes.subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
  expect(bytes.includes('Exif')).toBe(false);
  await button(page, 'Noch eins senden').click();
  await expect(page.getByLabel('Teil beschreiben')).toHaveValue('');
});

test('the page on the phone: nothing is lost when Kerf is away or the phone uncoupled', async ({ page }) => {
  let is: number | null = 204;
  const got = await servePage(page, () => is);
  await page.getByLabel('Teil beschreiben').fill('Ring 200');
  is = null;
  await button(page, 'Senden').click();
  await expect(page.getByText('Kerf ist nicht erreichbar.')).toBeVisible();
  is = 403;
  await button(page, 'Senden').click();
  await expect(page.getByText('Dieses Handy ist nicht mehr gekoppelt.')).toBeVisible();
  await expect(page.getByLabel('Teil beschreiben')).toHaveValue('Ring 200');
  // Kerf is back: the page notices by itself.
  is = null;
  await button(page, 'Senden').click();
  await expect(page.getByText('Kerf ist nicht erreichbar.')).toBeVisible();
  is = 204;
  await page.clock.runFor(6000);
  await expect(page.getByText('Verbunden', { exact: true })).toBeVisible();
  await button(page, 'Senden').click();
  await expect(page.getByText('In Kerf angekommen')).toBeVisible();
  expect(got.map((g) => [g.photo, g.text])).toEqual([[null, 'Ring 200']]);
});
