/** "Foto": from a picture of a part on the photo sheet to a sketch in true size. The pictures are made up, their sizes known: 160 × 110, four holes ⌀ 14, a slot 42 × 12. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { button, expect, test, view } from './steps';

const file = (name: string) => join(import.meta.dirname, 'photos', `${name}.jpg`);
const open = (page: Page, name: string) => page.locator('input[type=file]').first().setInputFiles(file(name));
const type = async (page: Page, keys: string) => {
  for (const k of keys) await page.keyboard.press(k);
};
async function photoPage(page: Page, query = '?ai=ready') {
  await page.goto(`/${query}`);
  await view(page, 'Zeichnen');
  await button(page, 'Foto').click();
}
/** Opens the field, types a number and takes it. */
async function enter(page: Page, field: RegExp, mm: string) {
  await button(page, field).click();
  await page.clock.runFor(50);
  await type(page, mm);
  await page.keyboard.press('Enter');
}

test('photo, thickness, one size checked: a sketch with its sizes, and undo brings the old one back', async ({ page }) => {
  await photoPage(page, '?ai=off');
  await open(page, 'plate');
  await expect(page.getByText('Umriss gefunden.')).toBeVisible();
  await button(page, /^In die Skizze.*Dicke fehlt/).click();
  await page.clock.runFor(50);
  await expect(page.getByRole('dialog', { name: 'Dicke des Teils' })).toBeVisible();
  await type(page, '5');
  await page.keyboard.press('Enter');
  await expect(page.getByText('160 × 110', { exact: true })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /4 Löcher.*14/ })).toBeVisible();
  await expect(page.locator('button[role=checkbox]', { hasText: /Langloch.*42 × 12/ })).toBeVisible();
  await button(page, '160 stimmt').click();
  await button(page, 'In die Skizze').click();

  await expect(button(page, 'Skizze')).toBeVisible();
  await expect(page.locator('image.behind')).toBeVisible();
  const check = button(page, /Maße aus dem Foto/);
  const count = async (l = check) => Number(/(\d+) Maße/.exec((await l.textContent())!)![1]);
  const n = await count();
  await expect(button(page, new RegExp(`^Aufs Blech.*${n} Maße nur aus dem Foto`))).toBeVisible();
  // One after the other: right, typed, the rest later.
  await check.click();
  await expect(page.getByText(`Maß 1 von ${n}:`)).toBeVisible();
  await expect(page.getByText('Höhe, blau in der Zeichnung')).toBeVisible();
  await button(page, '110 stimmt').click();
  await expect(page.getByText(`Maß 2 von ${n}:`)).toBeVisible();
  await button(page, 'Überspringen').click();
  await button(page, 'Rest später').click();
  expect(await count()).toBe(n - 1);
  await page.getByRole('switch', { name: 'Foto dahinter' }).click();
  await expect(page.locator('image.behind')).toBeHidden();
  // Kept in the library, it says where its sizes are from.
  await page.getByPlaceholder('Skizze').fill('Halteplatte');
  await button(page, 'In Bibliothek').click();
  await view(page, 'Bibliothek');
  await expect(page.getByText('Skizze aus Foto')).toBeVisible();
  await view(page, 'Zeichnen');
  for (let i = 0; i < 2; i++) await button(page, 'Rückgängig').first().click();
  await expect(check).toBeHidden();
  await expect(button(page, /^Aufs Blech.*erst zeichnen/)).toBeVisible();
});

test('a shadow is pointed at, place by place; a pen line is seen by itself', async ({ page }) => {
  await photoPage(page);
  await open(page, 'shadow');
  await expect(page.getByText('Umriss gefunden.')).toBeVisible();
  await enter(page, /^Dicke des Teils/, '5');
  await expect(page.getByText(/Schatten am Rand: Der Umriss ist an \d Stellen unsicher/)).toBeVisible();
  await button(page, /^In die Skizze.*Stellen ansehen/).click();
  const ok = button(page, 'Passt');
  for (let left = await ok.count(); left > 0; left--) {
    await ok.first().click();
    await expect(ok).toHaveCount(left - 1);
  }
  await expect(button(page, 'In die Skizze')).toBeEnabled();
  await button(page, '‹ Zurück').click();
  await button(page, 'Anderes Foto').click();
  await open(page, 'pen');
  // Straight and square: only the operator knows whether a part lay there.
  await expect(page.getByText('Eine Linie erkannt.')).toBeVisible();
  await expect(button(page, /In die Skizze.*Teil oder Zeichnung/)).toBeVisible();
  await button(page, /In die Skizze.*Teil oder Zeichnung/).click();
  await button(page, 'Um ein Teil gezogen').click();
  await expect(page.getByText('Kerf nimmt den Rand')).toBeVisible();
  await expect(page.getByText('160 × 110', { exact: true })).toBeVisible();
  await button(page, 'In die Skizze').click();
  await expect(button(page, /Maße aus dem Foto/)).toBeVisible();
});

test('a drawing is seen by itself; a gap closed is looked at, and its sizes are nothing to check', async ({ page }) => {
  await photoPage(page);
  await open(page, 'smiley');
  await expect(page.getByText('Eine Linie war offen. Kerf hat die Lücke geschlossen.')).toBeVisible();
  await expect(button(page, 'Zeichnung')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('checkbox', { name: 'Loch links' })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /Ausschnitt.*Lücke/ })).toBeVisible();
  await button(page, /^In die Skizze.*1 Stelle ansehen/).click();
  // It was the only one: back to the drawing by itself.
  await button(page, 'Passt').click();
  await expect(page.getByText('Zeichnung erkannt.')).toBeVisible();
  // The width is a wish: all of it follows.
  await enter(page, /^Breite/, '100');
  await expect(page.getByText(/^100 × 8\d(,5)?$/)).toBeVisible();
  const glaetten = page.getByRole('switch', { name: /Glätten/ });
  await expect(glaetten).toBeChecked();
  await button(page, 'In die Skizze').click();
  await expect(page.getByText('Foto dahinter')).toBeVisible();
  await expect(page.getByText(/aus dem Foto$/)).toHaveCount(0);
});

test('without the sheet Kerf says why, and a hole can be left out', async ({ page }) => {
  await photoPage(page);
  const none = await page.screenshot({ type: 'jpeg' });
  await page.locator('input[type=file]').first().setInputFiles({ name: 'a.jpg', mimeType: 'image/jpeg', buffer: none });
  await expect(page.getByText('Kein Fotoblatt gefunden.')).toBeVisible();
  await open(page, 'plate');
  await enter(page, /^Dicke des Teils/, '5');
  await button(page, '4 Löcher einzeln').click();
  await page.getByRole('checkbox', { name: 'Loch 1' }).click();
  await expect(page.getByRole('checkbox', { name: /4 Löcher/ })).toHaveAttribute('aria-checked', 'mixed');
});

test('the sheet comes out of the printer in true size, and the size measured is kept', async ({ page }) => {
  await photoPage(page);
  await page.evaluate(() => (window.print = () => void ((window as unknown as { printed: number }).printed = 1)));
  await button(page, 'Drucken').click();
  await page.waitForFunction(() => 'printed' in window);
  await page.emulateMedia({ media: 'print' });
  const mm = await page.locator('#kerf-print path').evaluate((p) => (p.getBoundingClientRect().width / 96) * 25.4);
  expect(mm).toBeGreaterThan(262.5);
  expect(mm).toBeLessThan(263.5);
  await expect(page.locator('#kerf-print svg')).toHaveCount(1);
  // The sheet alone, not the window: the app blocks a <style> put in later.
  await expect(page.locator('#app')).toBeHidden();
  await page.emulateMedia({ media: 'screen' });
  await enter(page, /^Gemessen/, '256');
  await page.reload();
  await view(page, 'Zeichnen');
  await button(page, 'Foto').click();
  await expect(button(page, /^Gemessen.*256/)).toBeVisible();
});

test('the sheet as printed, a plate on it, read again: every mark is free and the size is right', async ({ page }) => {
  await photoPage(page);
  await page.evaluate(() => (window.print = () => void ((window as unknown as { printed: number }).printed = 1)));
  await button(page, 'Drucken').click();
  await page.waitForFunction(() => 'printed' in window);
  await page.setViewportSize({ width: 1300, height: 900 });
  await page.emulateMedia({ media: 'print' });
  const sheet = page.locator('#kerf-print svg');
  // No word touches a mark: the marks lie 61.4 mm apart and are 17.4 wide.
  const words = await sheet.locator('text').evaluateAll((all) => all.map((t) => (t as SVGTextElement).getBBox()).map((b) => [b.x, b.x + b.width]));
  for (const [from, to] of words) for (let i = 0; i < 5; i++) expect(to! < 17 + i * 61.4 - 2 || from! > 17 + i * 61.4 + 19.4).toBe(true);
  await sheet.evaluate((s) => {
    const plate = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    plate.setAttribute('d', 'M88 65h120v80h-120z');
    plate.setAttribute('fill', '#555');
    s.append(plate);
  });
  const picture = await sheet.screenshot({ path: test.info().outputPath('sheet.png') });
  await page.emulateMedia({ media: 'screen' });
  await page.locator('input[type=file]').first().setInputFiles({ name: 'sheet.png', mimeType: 'image/png', buffer: picture });
  await expect(page.getByText('Umriss gefunden.')).toBeVisible();
  await button(page, /^In die Skizze.*Dicke fehlt/).click();
  await page.clock.runFor(50);
  await type(page, '1');
  await page.keyboard.press('Enter');
  await expect(page.getByText(/^(119|120|121)(,\d)? × (79|80|81)(,\d)?$/)).toBeVisible();
});

test('from the phone: a photo with the sheet goes to "Foto", without AI support any photo', async ({ page }) => {
  const send = (photo: string) => page.evaluate((e) => (window as unknown as { kerfPhone(e: unknown): void }).kerfPhone(e), { kind: 'sent', photo, text: '' });
  const plate = readFileSync(file('plate')).toString('base64');
  await page.goto('/?ai=ready');
  await view(page, 'Schneiden');
  await send(plate);
  await button(page, 'Ansehen').click();
  await expect(page.getByText('Umriss gefunden.')).toBeVisible();
  // One more while this one is worked on waits.
  await send(plate);
  await expect(page.getByText('Neues Foto vom Handy')).toBeVisible();

  await page.goto('/?ai=off');
  await view(page, 'Zeichnen');
  await button(page, 'Foto').click();
  await button(page, 'Vom Handy').click();
  await expect(page.getByRole('img', { name: 'QR-Code für das Handy' })).toBeVisible();
  await send(plate);
  await expect(page.getByText('Umriss gefunden.')).toBeVisible();
});
