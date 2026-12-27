/** The history: a job is noted by itself, found again and cut again; and the backup in Optionen. */
import type { Page } from '@playwright/test';
import { addPart, bar, button, connectAndHome, expect, firstStart, home, pass, planAndPreview, setUp, start, test, until, view } from './steps';

const done = (page: Page) => page.getByRole('region', { name: 'Fertig' });
const sheet = (page: Page, parts: number) => page.getByRole('img', { name: `Blech 1500 × 1000 mm mit ${parts} Teilen` });
/** The day and time over a job stand whole in their column, with and without the button beside them. */
const headStands = async (page: Page) => {
  const side = page.locator('section.side');
  const [head, all] = [await side.locator('h2').boundingBox(), await side.boundingBox()];
  expect(head!.y).toBeGreaterThanOrEqual(all!.y);
};
const past = async (page: Page) => {
  await view(page, 'Bibliothek');
  await button(page, 'Verlauf').click();
};

test.describe('after a job', () => {
  test.beforeEach(async ({ page }) => {
    await firstStart(page);
    await addPart(page, 'Ring', 2);
    await connectAndHome(page);
    await planAndPreview(page);
    await setUp(page);
    await start(page);
  });

  test('its parts go on the same sheet again, beside what is cut', async ({ page }) => {
    await until(page, done(page), 60);
    await past(page);
    await expect(button(page, /^Ring .* Baustahl 3 mm · 2 Teile/)).toBeVisible();
    await expect(page.getByText(/^4 Konturen in .* min/).or(page.getByText(/4 Konturen in/)).first()).toBeVisible();
    await button(page, '2 Teile aufs Blech').click();
    await expect(page.getByRole('heading', { name: 'Welches Blech liegt auf dem Tisch?' })).toBeVisible();
    await button(page, /^Dasselbe Blech/).click();
    await expect(page.getByRole('status').getByText(/auf dem Blech\.$/)).toBeVisible();
    await view(page, 'Schneiden');
    await expect(sheet(page, 2)).toContainText('gesperrt');
  });

  test('a new part asks for the sheet, and a new one is free', async ({ page }) => {
    await until(page, done(page), 60);
    await view(page, 'Zeichnen');
    await button(page, 'Ronde').click();
    await button(page, 'Aufs Blech').click();
    const ask = page.getByRole('dialog', { name: 'Welches Blech liegt auf dem Tisch?' });
    await ask.getByRole('button', { name: /^Ein neues Blech/ }).click();
    await expect(ask).toBeHidden();
    await view(page, 'Schneiden');
    // The number of pieces stays from the part before.
    await expect(sheet(page, 2)).toBeVisible();
    await expect(sheet(page, 2)).not.toContainText('gesperrt');
  });

  test('stopped: it waits at the machine, then only what is missing comes again, once', async ({ page }) => {
    await until(page, page.getByText('Kontur 3 von 4'), 30);
    await past(page);
    await expect(page.locator('section.side').getByText('Läuft gerade')).toBeVisible();
    await headStands(page);
    await view(page, 'Maschine');
    await pass(page, 2);
    await bar(page, 'Stopp').click();
    await until(page, page.getByText('2 Konturen sind geschnitten, 2 fehlen noch.'), 5);
    await past(page);
    await expect(page.getByText('1 von 2 Teilen fertig, gestoppt in Kontur 3 von 4')).toBeVisible();
    await expect(page.getByText('Wartet an der Maschine')).toBeVisible();
    await headStands(page);
    await expect(page.locator('section.side').getByText('1 von 2 fertig', { exact: true })).toBeVisible();
    await button(page, 'Zur Maschine ›').click();
    await home(page, 'Unterbrochen');
    await button(page, 'Job beenden …').click();
    await button(page, 'Job beenden').click();
    await past(page);
    await button(page, '1 Teil aufs Blech').click();
    await button(page, /^Ein neues Blech/).click();
    await view(page, 'Schneiden');
    await expect(page.getByRole('img', { name: /^Blech 1500 × 1000 mm mit 1 Teil/ })).toBeVisible();
  });

  test('is still there after a reload, and goes with its undo', async ({ page }) => {
    await until(page, done(page), 60);
    await past(page);
    await expect(button(page, /^Ring .* 2 Teile/)).toBeVisible();
    await page.reload();
    await past(page);
    await button(page, 'Eintrag löschen ›').click();
    await expect(page.getByText('Der Verlauf ist noch leer.')).toBeVisible();
    await button(page, 'Rückgängig').click();
    await expect(button(page, /^Ring .* 2 Teile/)).toBeVisible();
  });
});

test('a part found by its size is changed in Zeichnen, and the way leads back', async ({ page }) => {
  await page.goto('/?lang=de&view=library&past');
  await page.getByPlaceholder('Name oder Maß').fill('220 flansch');
  await expect(page.getByRole('heading', { name: '3 Teile' })).toBeVisible();
  await button(page, /^Flansch DN80 .* Baustahl 8 mm · zuletzt 3\. Dez|^Flansch DN80 .*8 × ⌀ 16 · Baustahl 8 mm/).click();
  await button(page, /^Anpassen/).click();
  await expect(page.getByText('Aus dem Verlauf, für Baustahl 8 mm')).toBeVisible();
  await button(page, 'Aufs Blech').click();
  // The empty sheet takes what the part was cut from.
  await expect(page.getByRole('status').getByText(/^Eingestellt ist jetzt Baustahl 8 mm\. 2 Teile/)).toBeVisible();
  await button(page, '‹ Zum Verlauf').click();
  await expect(page.getByRole('button', { name: 'Aufs Blech' })).toBeDisabled();
});

test('the whole sheet again, with its undo', async ({ page }) => {
  await page.goto('/?lang=de&view=library&past=lies');
  await page.locator('.row', { hasText: '8 Teile' }).click();
  await button(page, /^Ganzes Blech noch einmal/).click();
  await button(page, 'Ja, neues Blech').click();
  await expect(page.getByRole('img', { name: 'Blech 1000 × 500 mm mit 8 Teilen' })).toBeVisible();
  await button(page, 'Rückgängig').click();
  await expect(page.getByRole('img', { name: 'Blech 1000 × 500 mm mit 6 Teilen' })).toBeVisible();
});

test('a backup brings back what is missing, and the undo takes it away', async ({ page }) => {
  await page.goto('/?lang=de&view=settings&backup=ok');
  await button(page, /^Sicherung/).click();
  await button(page, 'Sicherungen ansehen ›').click();
  await button(page, /^Samstag|^Sonntag|^Montag|^Dienstag|^Mittwoch|^Donnerstag|^Freitag/).first().click();
  await button(page, '4 Teile und 3 Jobs zurückholen').click();
  await expect(page.getByText('4 Teile · 3 Jobs · 1 Maschine')).toBeVisible();
  await button(page, 'Rückgängig').click();
  await expect(page.getByText('0 Teile · 0 Jobs · 1 Maschine')).toBeVisible();
});

test('without the app a file is saved, and read again', async ({ page }) => {
  await firstStart(page);
  await addPart(page, 'Ring');
  await button(page, 'In Bibliothek').click().catch(() => {});
  await view(page, 'Optionen');
  await button(page, /^Sicherung/).click();
  const saving = page.waitForEvent('download');
  await button(page, 'Als Datei speichern').click();
  const file = await saving;
  expect(file.suggestedFilename()).toMatch(/^Kerf \d{4}-\d\d-\d\d \d\d-\d\d\.kerf$/);
  const chooser = page.waitForEvent('filechooser');
  await button(page, 'Aus Datei laden').click();
  await (await chooser).setFiles((await file.path())!);
  await expect(page.getByText('Hier fehlt nichts.')).toBeVisible();
});

test('another job chosen while Kerf asks for the sheet takes the question back', async ({ page }) => {
  await page.goto('/?lang=de&view=library&past=lies');
  await page.locator('.row', { hasText: '8 Teile' }).click();
  await button(page, '8 Teile aufs Blech').click();
  const title = page.getByRole('heading', { name: 'Welches Blech liegt auf dem Tisch?' });
  await expect(title).toBeVisible();
  await page.locator('.row', { hasText: '3 × geschnitten' }).click();
  await expect(title).toBeHidden();
  await page.locator('.row', { hasText: '8 Teile' }).click();
  await button(page, '8 Teile aufs Blech').click();
  await button(page, /^Ein neues Blech/).click();
  // From here the way leads to the sheet, not to the history that is open.
  await button(page, 'Zum Blech').click();
  await expect(page.getByRole('img', { name: /mit 8 Teilen$/ })).toBeVisible();
  await expect(page.getByText('Baustahl 3 mm').first()).toBeVisible();
});
