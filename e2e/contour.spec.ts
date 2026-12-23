/** Free contours: drawn corner by corner, changed at their corners, from words, and from a sketch full of sizes. */
import type { Page } from '@playwright/test';
import { button, expect, firstStart, test, view } from './steps';

const canvas = (page: Page) => page.getByRole('application');

async function openSketch(page: Page) {
  await view(page, 'Zeichnen');
  await button(page, 'Skizze').click();
}

/** Taps the canvas at a part of its width and height. */
async function tapAt(page: Page, x: number, y: number) {
  const b = (await canvas(page).boundingBox())!;
  await page.mouse.click(b.x + b.width * x, b.y + b.height * y);
}

/** Drags from one place on the canvas to another, as parts of its size. */
async function drag(page: Page, from: [number, number], to: [number, number]) {
  const b = (await canvas(page).boundingBox())!;
  const at = ([x, y]: [number, number]) => [b.x + b.width * x, b.y + b.height * y] as const;
  await page.mouse.move(...at(from));
  await page.mouse.down();
  await page.mouse.move(...at(to), { steps: 6 });
  // The drag is drawn once a frame, and the page's clock is ours.
  await page.clock.runFor(100);
  await page.mouse.up();
}

/** Types a value into a size field's keypad. */
async function enter(page: Page, field: RegExp, value: string) {
  await button(page, field).click();
  await page.clock.runFor(100);
  await page.keyboard.type(value);
  await button(page, 'Übernehmen').last().click();
}

test('drawn corner by corner, then changed at one of them', async ({ page }) => {
  await firstStart(page);
  await openSketch(page);
  await button(page, 'Kontur').click();
  await expect(page.getByText('Erste Ecke antippen')).toBeVisible();
  const corners: [number, number][] = [[0.25, 0.75], [0.75, 0.75], [0.75, 0.25], [0.25, 0.25]];
  for (const [x, y] of corners) await tapAt(page, x, y);
  await tapAt(page, 0.25, 0.75);
  await expect(page.getByText('Freie Kontur')).toBeVisible();
  await expect(button(page, 'Aufs Blech')).toBeEnabled();
  // All corners soft at once, and back.
  await button(page, 'Ecken weich runden').click();
  await expect(button(page, 'Ecken weich runden')).toBeHidden();
  await tapAt(page, 0.75, 0.25);
  const soft = page.getByRole('switch', { name: /^Weich gerundet/ });
  await expect(soft).toBeChecked();
  await expect(button(page, /^Radius/)).toBeHidden();
  await soft.click();
  await expect(button(page, /^Radius/)).toBeVisible();
  await button(page, 'Rückgängig').first().click();
  await button(page, 'Rückgängig').first().click();
  // One corner: a radius, and a place from the left.
  await tapAt(page, 0.75, 0.25);
  await enter(page, /^Radius/, '10');
  await expect(button(page, /^Radius/)).toContainText('10');
  await expect(canvas(page)).toContainText('R10');
  // One more corner on the bottom side, dragged up through the top: it crosses, and does not go on the sheet.
  await tapAt(page, 0.5, 0.75);
  await button(page, 'Ecke hier einfügen').click();
  await expect(button(page, 'Ecke entfernen')).toBeVisible();
  await drag(page, [0.5, 0.75], [0.5, 0.1]);
  await expect(page.getByText(/^Die Kontur kreuzt sich/)).toBeVisible();
  await expect(button(page, /^Aufs Blech/)).toContainText('Kontur kreuzt sich');
  await button(page, 'Rückgängig').first().click();
  await expect(page.getByText(/^Die Kontur kreuzt sich/)).toBeHidden();
  // The corner goes by the Delete key, not the contour.
  await tapAt(page, 0.5, 0.75);
  await page.keyboard.press('Delete');
  await expect(button(page, 'Aufs Blech')).toBeEnabled();
  await button(page, 'Aufs Blech').click();
  await expect(page.getByRole('status').getByText(/auf dem Blech\.$/)).toBeVisible();
});

test('a hole in it is placed from its left and bottom edge', async ({ page }) => {
  await firstStart(page);
  await openSketch(page);
  await button(page, 'Kontur').click();
  for (const [x, y] of [[0.25, 0.75], [0.75, 0.75], [0.5, 0.2]] as const) await tapAt(page, x, y);
  await button(page, 'Kontur schließen').click();
  await button(page, 'Kreis').click();
  await tapAt(page, 0.5, 0.6);
  await tapAt(page, 0.55, 0.6);
  await button(page, 'Auswählen').click();
  await tapAt(page, 0.55, 0.6);
  await enter(page, /^Durchmesser/, '12');
  await enter(page, /^Mitte von links/, '40');
  await expect(button(page, /^Mitte von links/)).toContainText('40');
  await expect(button(page, 'Aufs Blech')).toBeEnabled();
});

test('a shape from words is one contour, without a size on every side', async ({ page }) => {
  await page.goto('/?ai=ready');
  await openSketch(page);
  await button(page, /^Teil beschreiben/).click();
  await page.getByRole('textbox', { name: 'Teil beschreiben' }).fill('Ein Pferd, 200 breit, mit einem Loch zum Aufhängen');
  await button(page, 'Vorschlag zeichnen').click();
  await page.clock.runFor(1000);
  await expect(page.getByText('noch nicht in der Skizze')).toBeVisible();
  // Width, height and the hole.
  await expect(canvas(page).locator('text.size')).toHaveCount(3);
  await expect(canvas(page)).toContainText('200');
  // One row for the whole shape, not its 28 sides.
  await expect(page.getByRole('checkbox', { name: /^Umriss: freie Form, 200 × 168 mm/ })).toBeVisible();
  await expect(page.getByRole('checkbox')).toHaveCount(4);
  for (const row of await page.getByRole('checkbox').all()) await row.click();
  await button(page, /^Übernehmen/).click();
  await expect(page.getByText('Der Vorschlag ist jetzt deine Skizze.')).toBeVisible();
  await expect(button(page, 'Aufs Blech')).toBeEnabled();
});

test('a sketch with many sizes shows the overall one, and can become a contour', async ({ page }) => {
  await firstStart(page);
  // Stored by an earlier version: 14 sides, each with its length and its angle.
  await page.evaluate(() => {
    const n = 14;
    const pts = Array.from({ length: n }, (_, i) => {
      const r = i % 2 ? 40 : 80;
      return { id: i + 1, x: 100 + r * Math.cos((2 * Math.PI * i) / n + 0.1), y: 100 + r * Math.sin((2 * Math.PI * i) / n + 0.1) };
    });
    const ents = pts.map((p, i) => ({ id: n + 1 + i, kind: 'line', a: p.id, b: pts[(i + 1) % n]!.id }));
    const cons = ents.slice(0, -1).flatMap((e, i) => {
      const [a, b] = [pts[i]!, pts[(i + 1) % n]!];
      const d = ((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI + 360) % 180;
      return [
        { id: 100 + 2 * i, kind: 'length', e: e.id, value: Math.hypot(b.x - a.x, b.y - a.y) },
        { id: 101 + 2 * i, kind: 'angle', e: e.id, value: d > 90 ? 180 - d : d, side: d > 90 ? -1 : 1 },
      ];
    });
    localStorage.setItem('kerf.sketch', JSON.stringify({ pts, ents, cons, pats: [], next: 200 }));
  });
  await page.reload();
  await openSketch(page);
  await expect(canvas(page).locator('text.size')).toHaveCount(2);
  await expect(button(page, 'Aufs Blech')).toBeEnabled();
  await button(page, 'In freie Kontur umwandeln').click();
  await expect(page.getByText('Freie Kontur')).toBeVisible();
  await expect(canvas(page).locator('text.size')).toHaveCount(2);
  await expect(button(page, 'Aufs Blech')).toBeEnabled();
  await enter(page, /^Breite gesamt/, '300');
  await expect(canvas(page)).toContainText('300');
  await button(page, 'Rückgängig').first().click();
  await button(page, 'Rückgängig').first().click();
  await expect(button(page, 'In freie Kontur umwandeln')).toBeVisible();
});
