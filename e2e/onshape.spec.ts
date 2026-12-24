/** Parts from Onshape (`?onshape=…`, a stand-in): from the key to the sheet, and nothing of it to type into in the web demo. */
import type { Page } from '@playwright/test';
import { button, expect, test, view } from './steps';

/** A page with preview params starts without the question for the machine. */
const open = async (page: Page, query: string) => void (await page.goto(`/${query}`));
const files = async (page: Page) => {
  await view(page, 'Zeichnen');
  await button(page, 'Datei').click();
};
/** The stand-in takes a moment for each answer. */
const answer = (page: Page) => page.clock.runFor(400);

test('the web demo has no field for a key and no way there', async ({ page }) => {
  await page.route('https://demo.test/**', async (r) => r.fulfill({ response: await r.fetch({ url: r.request().url().replace('https://demo.test', 'http://localhost:4173') }) }));
  await page.goto('https://demo.test/?onshape=ready');
  await files(page);
  await expect(button(page, 'Zeichnung öffnen')).toBeVisible();
  await expect(button(page, /Onshape/)).toHaveCount(0);
  await view(page, 'Optionen');
  await button(page, /^Onshape/).click();
  await expect(page.getByText('In dieser Demo absichtlich ausgeschaltet')).toBeVisible();
  await expect(page.locator('input')).toHaveCount(0);
});

test('from the key to the parts on the sheet and in the library', async ({ page }) => {
  await open(page, '?onshape=none');
  await files(page);
  await button(page, 'Aus Onshape').click();
  await button(page, 'Einrichten').click();
  await page.getByLabel('API-Schlüssel').fill('abcdefgh1234');
  await page.getByLabel('Geheimer Schlüssel').fill('falsch');
  await button(page, 'Verbinden').click();
  await expect(page.getByText('Onshape nimmt den Schlüssel nicht an.')).toBeVisible();
  await page.getByLabel('Geheimer Schlüssel').fill('geheim');
  await button(page, 'Verbinden').click();
  await answer(page);
  await expect(page.getByText('•••• 1234')).toBeVisible();
  await button(page, 'Teile holen').click();
  await button(page, /^Plasmatisch/).click();
  await answer(page);
  await button(page, /^Halterung/).click();
  await answer(page);
  await expect(button(page, /Grundplatte/)).toHaveAttribute('aria-pressed', 'true');
  await expect(button(page, /Rippe.*5 mm dick/)).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByText('Nicht flach: Welle')).toBeVisible();
  // For another sheet: said, and placed all the same.
  await button(page, /Rippe/).click();
  await expect(button(page, /^Aufs Blech/)).toContainText('5 mm dick, Blech hat 3 mm');
  await button(page, /Rippe/).click();
  await button(page, 'Aufs Blech').click();
  await expect(page.getByRole('status').getByText(/auf dem Blech\.$/)).toBeVisible();
  await button(page, 'In Bibliothek').click();
  await view(page, 'Bibliothek');
  await button(page, /Lasche/).click();
  await button(page, 'Neu holen').click();
  await answer(page);
  await expect(button(page, /Lasche/)).toHaveAttribute('aria-pressed', 'true');
  await expect(button(page, /Grundplatte/)).toHaveAttribute('aria-pressed', 'false');
  // The key can go again.
  await view(page, 'Optionen');
  await button(page, /^Onshape/).click();
  await button(page, 'Entfernen ›').click();
  await button(page, 'Entfernen').click();
  await expect(page.getByLabel('Geheimer Schlüssel')).toBeVisible();
});

test('what goes wrong is said, and a wait can be called off', async ({ page }) => {
  await open(page, '?onshape=ready-offline');
  await files(page);
  await button(page, 'Aus Onshape').click();
  await answer(page);
  await expect(page.getByText('Onshape ist nicht erreichbar. Geht das Internet?')).toBeVisible();
  await expect(button(page, 'Nochmal versuchen ›')).toBeVisible();
  await open(page, '?onshape=ready-key');
  await files(page);
  await button(page, 'Aus Onshape').click();
  await answer(page);
  await button(page, 'Neuen Schlüssel eingeben ›').click();
  await expect(page.getByText('Onshape nimmt den Schlüssel nicht an.')).toBeVisible();
  await expect(page.getByLabel('Geheimer Schlüssel')).toBeVisible();
  await expect(button(page, 'Teile holen')).toHaveCount(0);
  await open(page, '?onshape=ready-wait');
  await files(page);
  await button(page, 'Aus Onshape').click();
  await expect(page.getByText('Onshape wird gefragt …')).toBeVisible();
  await page.getByRole('status').getByRole('button', { name: 'Abbrechen' }).click();
  await expect(page.getByText('Onshape wird gefragt …')).toBeHidden();
});
