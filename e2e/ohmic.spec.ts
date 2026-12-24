/** Ohmic sensing on the simulator: switched on in Optionen, a job with and without contact at the shield. */
import type { Page } from '@playwright/test';
import { addPart, bar, button, connectAndHome, expect, firstStart, pass, planAndPreview, setUp, start, test, until, view } from './steps';

const probing = async (page: Page) => {
  await view(page, 'Optionen');
  await button(page, /^Antasten/).click();
};

test('off there is only the switch travel', async ({ page }) => {
  await firstStart(page);
  await probing(page);
  await expect(page.getByRole('switch')).toHaveCount(1);
  await expect(button(page, /^Schaltweg Schwimmer/)).toBeVisible();
  await expect(page.getByText('Kontakte jetzt')).toBeHidden();
});

test('a shield without contact: the job goes on with the float switch and says so', async ({ page }) => {
  await firstStart(page);
  await addPart(page, 'Ring', 1);
  await connectAndHome(page);
  await probing(page);
  await page.getByRole('switch', { name: /^Ohmic Sensing/ }).click();
  await expect(page.getByText('Kappe und Blech mit einem Draht verbinden')).toBeVisible();
  await planAndPreview(page);
  await setUp(page);
  await start(page);
  await pass(page, 8);
  // Not to be changed under a running job.
  await probing(page);
  await expect(page.getByRole('switch', { name: /^Ohmic Sensing/ })).toBeDisabled();
  await expect(page.getByText('mit einem Draht verbinden')).toBeHidden();
  await view(page, 'Maschine');
  await expect(page.getByText(/^Ohmic ohne Kontakt/)).toBeHidden();
  await until(page, page.getByRole('region', { name: 'Fertig' }), 60);
  await expect(page.getByText(/Ohmic ohne Kontakt/)).toBeHidden();

  await probing(page);
  await page.getByRole('switch', { name: /Ohmic schaltet nicht/ }).click();
  await view(page, 'Maschine');
  await button(page, /^Nächstes Blech/).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox').click();
  await dialog.getByRole('button', { name: /^Start|^Simulieren/ }).click();
  await until(page, page.getByText('Ohmic ohne Kontakt bei Kontur 1, Höhe vom Schwimmer. Der Job läuft weiter.'), 20);
  await expect(bar(page, 'Stopp')).toBeEnabled();
  await until(page, page.getByRole('region', { name: 'Fertig' }), 60);
  await expect(page.getByText('Ohmic ohne Kontakt bei 2 von 2 Einstichen, Höhe vom Schwimmer.', { exact: true })).toBeVisible();
});
