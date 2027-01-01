/** Files from OneDrive, Google Drive, this computer and FTP servers (`?places=…`, stand-ins): all browsed the same way. */
import type { Page } from '@playwright/test';
import { button, expect, test, view } from './steps';

const open = async (page: Page, how: string) => {
  await page.goto(`/?places=${how}`);
  await view(page, 'Zeichnen');
  await button(page, 'Datei').click();
};
/** The stand-in takes a moment for each answer. */
const answer = (page: Page) => page.clock.runFor(500);

test('from a cloud folder to the sheet and the library, and fetched again from there', async ({ page }) => {
  await open(page, 'ready');
  await answer(page);
  await button(page, /^OneDrive/).click();
  await answer(page);
  await expect(page.getByRole('heading', { name: 'Zeichnungen', exact: true })).toBeFocused();
  await expect(page.getByText(/5 andere Dateien kann Kerf nicht öffnen \(SLDPRT, PDF\)/)).toBeVisible();
  await button(page, /^Flansch DN65\.dxf/).click();
  await answer(page);
  await expect(page.getByText('Aus OneDrive.')).toBeVisible();
  await button(page, 'In Bibliothek').click();
  await button(page, '‹ Zeichnungen').click();
  await expect(button(page, /^Lasche\.dxf/)).toContainText('nur in der Cloud');
  await view(page, 'Bibliothek');
  await button(page, /^Flansch DN65/).click();
  await expect(page.getByText(/Aus „Flansch DN65\.dxf“ \(OneDrive\)/)).toBeVisible();
  await button(page, 'Neu holen').click();
  await answer(page);
  await expect(button(page, 'Aufs Blech')).toBeVisible();
});

test('the path leads back, and a search reaches all folders of a place', async ({ page }) => {
  await open(page, 'ready');
  await answer(page);
  await button(page, /^OneDrive/).click();
  await answer(page);
  await page.getByRole('textbox').fill('halter');
  await expect(page.getByText('1 in diesem Ordner')).toBeVisible();
  await button(page, 'Überall in OneDrive suchen ›').click();
  await answer(page);
  await expect(page.getByText('1 weitere in OneDrive')).toBeFocused();
  await button(page, '‹ Zurück').click();
  await expect(page.getByRole('textbox')).toHaveValue('');
  await button(page, 'Werkstatt').click();
  await answer(page);
  await expect(button(page, 'Bestellungen')).toBeVisible();
  await button(page, 'Bestellungen').click();
  await answer(page);
  await expect(page.getByText('Hier liegt nichts, was Kerf öffnen kann.')).toBeVisible();
  await button(page, 'Orte').click();
  await button(page, /^Werkstatt-NAS/).click();
  await answer(page);
  await page.getByRole('textbox').fill('halter');
  await expect(button(page, /^Überall/)).toHaveCount(0);
});

test('a server away: what Kerf still has can be opened', async ({ page }) => {
  await open(page, 'ready-offline');
  await answer(page);
  await button(page, /^Werkstatt-NAS/).click();
  await answer(page);
  await expect(page.getByText('Werkstatt-NAS antwortet nicht.')).toBeVisible();
  await button(page, /^lochleiste\.dxf/).click();
  await answer(page);
  await expect(page.getByText(/Das ist der Stand vom .*, den Kerf noch hatte\./)).toBeVisible();
  await expect(button(page, 'Aufs Blech')).toBeVisible();
});

test('a large file shows how far it is and can be called off', async ({ page }) => {
  await open(page, 'ready');
  await answer(page);
  await button(page, /^OneDrive/).click();
  await answer(page);
  await button(page, /^Gehäuse kpl\.step/).click();
  await page.clock.runFor(1500);
  await expect(page.getByText('Gehäuse kpl.step wird geholt')).toBeVisible();
  await expect(page.getByText(/ von 38 MB$/)).toBeVisible();
  await button(page, 'Abbrechen').click();
  await expect(button(page, /^Gehäuse kpl\.step/)).toBeVisible();
});

test('a server is added: nothing is sent unencrypted without a yes', async ({ page }) => {
  await open(page, 'none');
  await answer(page);
  await expect(page.getByText(/kommen über „Ort hinzufügen“ dazu/)).toBeVisible();
  await button(page, 'Ort hinzufügen ›').click();
  await button(page, '+ FTP-Server hinzufügen').click();
  const connect = button(page, 'Verbinden');
  await expect(connect).toBeDisabled();
  await page.getByLabel('Adresse').fill('offen.local');
  await page.getByLabel('Name in Kerf').fill('Halle');
  await page.getByLabel('Benutzer').fill('werkstatt');
  await page.getByLabel('Passwort').fill('falsch');
  // Another row may be looked at meanwhile.
  await button(page, /^OneDrive/).click();
  await button(page, /^Neuer FTP-Server/).click();
  await expect(page.getByLabel('Adresse')).toHaveValue('offen.local');
  await page.getByLabel('Passwort').fill('falsch');
  await connect.click();
  await answer(page);
  await expect(page.getByText('Dieser Server verschlüsselt nicht.')).toBeVisible();
  await button(page, 'Trotzdem verbinden').click();
  await answer(page);
  await expect(page.getByText('Halle nimmt das Passwort nicht an.')).toBeVisible();
  await page.getByLabel('Passwort').fill('richtig');
  await connect.click();
  await answer(page);
  await expect(page.getByText('Passwort gespeichert, Übertragung unverschlüsselt')).toBeVisible();
  await button(page, 'Name in Kerf: Ändern').click();
  await page.getByLabel('Name in Kerf').fill('Halle 2');
  await button(page, 'Speichern').click();
  await button(page, 'Dateien öffnen').click();
  await answer(page);
  await expect(page.getByRole('heading', { name: 'Halle 2' })).toBeVisible();
  await expect(button(page, /^grundplatte\.dxf/)).toBeVisible();
  await view(page, 'Optionen');
  await button(page, /^Schnittstellen/).click();
  await button(page, /^Halle/).click();
  await button(page, 'Entfernen ›').click();
  await button(page, 'Entfernen').click();
  await expect(button(page, /^Halle/)).toHaveCount(0);
});

test('OneDrive can be left out of the places', async ({ page }) => {
  await open(page, 'ready');
  await answer(page);
  await button(page, 'Ort hinzufügen ›').click();
  await button(page, /^OneDrive/).click();
  await page.getByRole('switch', { name: 'Als Ort zeigen' }).click();
  await view(page, 'Zeichnen');
  await expect(button(page, /^Google Drive/)).toBeVisible();
  await expect(button(page, /^OneDrive/)).toHaveCount(0);
});

test('a password that is not taken leads straight to the field for a new one', async ({ page }) => {
  await open(page, 'ready-login');
  await answer(page);
  await button(page, /^Werkstatt-NAS/).click();
  await answer(page);
  await page.setViewportSize({ width: 1024, height: 700 });
  await button(page, 'Neues Passwort eingeben ›').click();
  await expect(page.getByLabel('Passwort')).toBeFocused();
  await expect(page.getByText('Passwort wird nicht angenommen')).toBeVisible();
  await expect(button(page, /^Schnittstellen/)).toBeInViewport({ ratio: 1 });
});
