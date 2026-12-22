/** From the drawing to the cut part, on the simulator: start, pause, stop, go on, reload. */
import type { Page } from '@playwright/test';
import { addPart, bar, button, connectAndHome, expect, firstStart, home, pass, planAndPreview, setUp, start, state, test, until, view } from './steps';

const done = (page: Page) => page.getByRole('region', { name: 'Fertig' });

test.beforeEach(async ({ page }) => {
  await firstStart(page);
  await addPart(page, 'Ring', 2);
  await connectAndHome(page);
  await planAndPreview(page);
  await setUp(page);
});

test('cuts a sheet, with a pause in between', async ({ page }) => {
  await start(page);
  await pass(page, 8);
  await bar(page, 'Pause').click();
  await until(page, state(page, 'Pause'), 5);
  await expect(page.getByText('Brenner brennt noch')).toBeVisible();
  const progress = page.getByText(/^Kontur \d von 4$/);
  const before = await progress.textContent();
  await pass(page, 10);
  await expect(progress).toHaveText(before!);
  await bar(page, 'Weiter').click();
  await until(page, done(page), 60);
  await expect(page.getByText(/^4 Konturen in /)).toBeVisible();
  // The cut area is locked for the parts that come next.
  await button(page, 'Weitere Teile aus diesem Blech').click();
  await expect(page.getByRole('img', { name: 'Blech 1500 × 1000 mm mit 0 Teilen' })).toContainText('gesperrt');
  await expect(button(page, 'Alle gesperrten Flächen freigeben')).toBeVisible();
});

test('goes on after a stop in the middle of a cut', async ({ page }) => {
  await start(page);
  await until(page, page.getByText('Kontur 3 von 4'), 30);
  await pass(page, 2);
  await bar(page, 'Stopp').click();
  await until(page, page.getByText('2 Konturen sind geschnitten, 2 fehlen noch.'), 5);
  // Not before the machine knows again where it is.
  await expect(button(page, /^Ab Kontur 3/)).toBeDisabled();
  await home(page, 'Unterbrochen');
  await button(page, 'Ab Kontur 3 fortsetzen').click();
  await expect(page.getByRole('alertdialog')).toContainText('2 Zündungen');
  await button(page, 'Simulieren').click();
  await until(page, done(page), 60);
});

test('a reload in the middle of a job loses neither the job nor the lock on the zero', async ({ page }) => {
  await start(page);
  await pass(page, 8);
  await page.reload();
  await view(page, 'Maschine');
  await button(page, /^Ohne Maschine ausprobieren/).click();
  await expect(page.getByText('Kerf wurde neu gestartet, während der Job lief')).toBeVisible();
  await home(page, 'Unterbrochen');
  // The new simulator does not know the old zero: going on would cut in the wrong place.
  await expect(button(page, /Nullpunkt anders als beim Stopp/)).toBeDisabled();
  await button(page, 'Job beenden …').click();
  await button(page, 'Job beenden').click();
  await expect(page.getByRole('region', { name: 'Einrichten' })).toBeVisible();
  await expect(page.getByText(/^Nullen gesperrt/)).toBeHidden();
});
