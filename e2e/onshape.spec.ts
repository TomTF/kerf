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
  await expect(button(page, 'Datei öffnen')).toBeVisible();
  await expect(button(page, /Onshape|OneDrive|Ort hinzufügen/)).toHaveCount(0);
  await view(page, 'Optionen');
  await button(page, /^Schnittstellen/).click();
  await expect(page.getByText('In dieser Demo absichtlich ausgeschaltet')).toBeVisible();
  await expect(page.locator('input')).toHaveCount(0);
});

test('from the key to the parts on the sheet and in the library', async ({ page }) => {
  await open(page, '?onshape=none');
  await files(page);
  await button(page, 'Ort hinzufügen ›').click();
  await button(page, /^Onshape/).click();
  await page.getByLabel('API-Schlüssel').fill('abcdefgh1234');
  await page.getByLabel('Geheimer Schlüssel').fill('falsch');
  await button(page, 'Verbinden').click();
  await expect(page.getByText('Onshape nimmt den Schlüssel nicht an.')).toBeVisible();
  await page.getByLabel('Geheimer Schlüssel').fill('geheim');
  await button(page, 'Verbinden').click();
  await answer(page);
  await expect(page.getByText('•••• 1234')).toBeVisible();
  await button(page, 'Dateien öffnen').click();
  await button(page, /^Plasmatisch/).click();
  await answer(page);
  await button(page, /^Halterung/).click();
  await answer(page);
  const box = (name: string) => page.getByRole('checkbox', { name: `${name} mitschneiden` });
  await expect(box('Grundplatte')).toBeChecked();
  await expect(box('Rippe')).not.toBeChecked();
  await expect(page.getByText('3 Stück angehakt')).toBeVisible();
  // For another sheet: said, and placed all the same.
  await box('Rippe').click();
  await expect(button(page, /^4 Stück aufs Blech/)).toContainText('5 mm dick, Blech hat 3 mm');
  await box('Rippe').click();
  // Two faces of a part in space, one of them tapped on the part itself.
  await button(page, /^Konsole/).click();
  await button(page, 'Flächen ändern').click();
  await button(page, /^hinten/).click();
  await button(page, '2 Flächen übernehmen').click();
  await expect(page.getByText('2 Flächen, werden 2 Teile')).toBeVisible();
  await button(page, 'Flächen ändern').click();
  const part = (await page.getByRole('img', { name: 'Konsole' }).boundingBox())!;
  await page.mouse.click(part.x + part.width / 2, part.y + part.height / 2);
  await expect(button(page, /übernehmen$/)).not.toContainText('2 Flächen');
  // The other side of a plate is the same plate.
  await expect(button(page, /^unten/)).toHaveCount(0);
  await button(page, '‹ Zurück').click();
  await expect(page.getByText('5 Stück angehakt')).toBeVisible();
  await button(page, /^5 Stück aufs Blech/).click();
  await expect(page.getByRole('status').getByText(/auf dem Blech\.$/)).toBeVisible();
  // A sketch counts as well; an open one goes on as a drawing.
  await button(page, 'Skizzen').click();
  await answer(page);
  await box('Dichtung').click();
  await expect(page.getByText('6 Stück angehakt')).toBeVisible();
  await button(page, 'In Bibliothek').click();
  await button(page, /^Schablone/).click();
  await button(page, 'Lücken zeigen ›').click();
  await expect(button(page, '‹ Halterung')).toBeVisible();
  await view(page, 'Bibliothek');
  await button(page, /^Konsole 2/).click();
  await button(page, 'Neu holen').click();
  await answer(page);
  await expect(page.getByText('1 Stück angehakt')).toBeVisible();
  await expect(box('Konsole')).toBeChecked();
  // The key can go again.
  await view(page, 'Optionen');
  await button(page, /^Schnittstellen/).click();
  await button(page, /^Onshape/).click();
  await button(page, 'Entfernen ›').click();
  await button(page, 'Entfernen').click();
  await expect(page.getByLabel('Geheimer Schlüssel')).toBeVisible();
});

test('what goes wrong is said, and a wait can be called off', async ({ page }) => {
  await open(page, '?onshape=ready-offline');
  await files(page);
  await button(page, /^Onshape/).click();
  await answer(page);
  await expect(page.getByText('Onshape ist nicht erreichbar. Geht das Internet?')).toBeVisible();
  await expect(button(page, 'Nochmal versuchen')).toBeVisible();
  await open(page, '?onshape=ready-key');
  await files(page);
  await button(page, /^Onshape/).click();
  await answer(page);
  await button(page, 'Neuen Schlüssel eingeben ›').click();
  await expect(page.getByText('Onshape nimmt den Schlüssel nicht an.')).toBeVisible();
  await expect(page.getByLabel('Geheimer Schlüssel')).toBeVisible();
  await expect(button(page, 'Dateien öffnen')).toHaveCount(0);
  await open(page, '?onshape=ready-wait');
  await files(page);
  await button(page, /^Onshape/).click();
  await expect(page.getByText('Onshape wird gefragt …')).toBeVisible();
  await page.getByRole('status').getByRole('button', { name: 'Abbrechen' }).click();
  await expect(page.getByText('Onshape wird gefragt …')).toBeHidden();
});
