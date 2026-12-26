/** Files from outside, another machine, the other language. */
import { readFileSync } from 'node:fs';
import { FILE_WITHOUT_PROBE } from '../ui/src/lib/job/fixtures';
import { dxf, OPEN_OUTLINE, PLATE } from '../ui/src/lib/cam/drawings';
import { button, chooseFile, connectAndHome, expect, firstStart, playPreview, setUp, start, test, until, view } from './steps';

test('a G-code file that ignites without probing gets its probes and runs', async ({ page }) => {
  await firstStart(page);
  await connectAndHome(page);
  await chooseFile(page, 'Datei öffnen', 'halter.nc', FILE_WITHOUT_PROBE);
  await expect(page.getByText('Kann nicht starten: zündet ohne Antasten')).toBeVisible();
  await expect(button(page, /^Start/)).toBeDisabled();
  await button(page, 'Antasten einfügen').click();
  await button(page, 'Vorschau ansehen').first().click();
  await playPreview(page);
  await setUp(page);
  await start(page);
  await until(page, page.getByRole('region', { name: 'Fertig' }), 150);
});

/** A plate of 80 × 50 mm with a hole of 20 mm, as a CAD program writes it (R12). */
const DXF = [
  '0\nSECTION\n2\nHEADER\n9\n$INSUNITS\n70\n4\n0\nENDSEC\n0\nSECTION\n2\nENTITIES',
  ...[[0, 0, 80, 0], [80, 0, 80, 50], [80, 50, 0, 50], [0, 50, 0, 0]].map(([a, b, c, d]) => `0\nLINE\n8\n0\n10\n${a}\n20\n${b}\n11\n${c}\n21\n${d}`),
  '0\nCIRCLE\n8\n0\n10\n40\n20\n25\n40\n10',
  '0\nENDSEC\n0\nEOF\n',
].join('\n');

test('a DXF drawing becomes a part on the sheet and a program', async ({ page }) => {
  await firstStart(page);
  await view(page, 'Zeichnen');
  await button(page, 'Datei').click();
  await chooseFile(page, 'Datei öffnen', 'platte.dxf', DXF);
  await expect(page.getByText(/80 × 50 mm/).first()).toBeVisible();
  await button(page, 'Aufs Blech').click();
  await view(page, 'Schneiden');
  await expect(page.getByRole('region', { name: 'Teile (1)' })).toBeVisible();
  await button(page, 'Prüfen und an die Maschine').click();
  await expect(page.getByText(/^2 Konturen/)).toBeVisible();
  await expect(button(page, '0 Fehler')).toBeVisible();
});

test('a DXF drawing without a unit can be taken as inches', async ({ page }) => {
  await firstStart(page);
  await view(page, 'Zeichnen');
  await button(page, 'Datei').click();
  await chooseFile(page, 'Datei öffnen', 'platte.dxf', DXF.replace('9\n$INSUNITS\n70\n4\n', ''));
  await expect(page.getByText(/80 × 50 mm · 1 Loch/)).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Millimeter' })).toBeChecked();
  await page.getByRole('radio', { name: 'Zoll' }).click();
  await expect(page.getByText(/2032 × 1270 mm · 1 Loch/)).toBeVisible();
  await page.getByRole('radio', { name: 'Millimeter' }).click();
  await button(page, 'Aufs Blech').click();
  await view(page, 'Schneiden');
  await expect(page.getByRole('region', { name: 'Teile (1)' })).toBeVisible();
});

/** A coat rack as a drawing program writes it: numbers meant as mm, no unit, curves, a text. */
const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 140">
  <path fill="#444" fill-rule="evenodd" d="M20 0H300A20 20 0 0 1 320 20V120A20 20 0 0 1 300 140H20A20 20 0 0 1 0 120V20A20 20 0 0 1 20 0Z
    M160 112C120 84 104 68 104 50A28 28 0 0 1 160 42A28 28 0 0 1 216 50C216 68 200 84 160 112Z"/>
  <circle cx="42" cy="70" r="8" fill="white"/><circle cx="278" cy="70" r="8" fill="white"/>
  <text x="40" y="130">Garderobe</text></svg>`;

test('an SVG drawing without a size is asked for it, then cut', async ({ page }) => {
  await firstStart(page);
  await view(page, 'Zeichnen');
  await button(page, 'Datei').click();
  await chooseFile(page, 'Datei öffnen', 'garderobe.svg', SVG);
  await expect(page.getByText('Welche Größe stimmt?')).toBeVisible();
  await expect(page.getByText(/1 × Text wird nicht geschnitten/)).toBeVisible();
  // The main button leads to the question first.
  await button(page, /^Aufs Blech/).click();
  await expect(button(page, /^84,7 × 37 mm/)).toBeFocused();
  await button(page, '320 × 140 mm').click();
  await expect(page.getByText('Welche Größe stimmt?')).toBeHidden();
  await expect(page.getByText(/320 × 140 mm · 3 Löcher/)).toBeVisible();
  // Half the height: the width goes along.
  await button(page, /^Höhe/).click();
  // The keypad takes the focus a frame after it opens; keys before that go nowhere.
  await expect(page.getByRole('dialog', { name: 'Höhe' })).toBeFocused();
  await page.keyboard.type('70');
  await page.keyboard.press('Enter');
  await expect(page.getByText(/160 × 70 mm · 3 Löcher/)).toBeVisible();
  await button(page, 'Aufs Blech').click();
  await view(page, 'Schneiden');
  await expect(page.getByRole('region', { name: 'Teile (1)' })).toBeVisible();
  await button(page, 'Prüfen und an die Maschine').click();
  await expect(page.getByText(/^4 Konturen/)).toBeVisible();
  await expect(button(page, '0 Fehler')).toBeVisible();
});

test('open ends in a drawing are shown, seen close up and repaired', async ({ page }) => {
  await firstStart(page);
  await view(page, 'Zeichnen');
  await button(page, 'Datei').click();
  await chooseFile(page, 'Datei öffnen', 'halteplatte.dxf', dxf(PLATE));
  await expect(button(page, '2 Stellen reparieren')).toBeVisible();
  await expect(page.getByText('96 × 68 mm · 4 Löcher, 2 fehlen')).toBeVisible();
  await expect(button(page, /^Aufs Blech/)).toContainText('2 Löcher fehlen');
  // The number in the picture leads to the spot; repaired, the next one waits.
  await button(page, 'Stelle 1').click();
  await expect(page.getByText('Kerf ergänzt die gestrichelte Linie.')).toBeVisible();
  await button(page, 'Reparieren').click();
  await expect(page.getByText('Die Lücke ist geschlossen.')).toBeVisible();
  await button(page, 'Nächste Stelle ›').click();
  await expect(page.getByText('Das überstehende Stück fällt weg.')).toBeVisible();
  await button(page, 'So lassen').click();
  await button(page, '‹ Ganze Zeichnung').click();
  await expect(page.getByText('96 × 68 mm · 5 Löcher, 1 fehlt')).toBeVisible();
  await button(page, 'Rückgängig').click();
  await button(page, /^2 Linie steht 1,2 mm über/).click();
  await button(page, 'Doch reparieren').click();
  await button(page, '‹ Ganze Zeichnung').click();
  await button(page, '1 Stelle reparieren').click();
  await expect(page.getByText('2 Stellen repariert')).toBeVisible();
  await expect(page.getByText('96 × 68 mm · 6 Löcher', { exact: true })).toBeVisible();
  await button(page, 'Aufs Blech').click();
  await view(page, 'Schneiden');
  await button(page, 'Prüfen und an die Maschine').click();
  await expect(page.getByText(/^7 Konturen/)).toBeVisible();
  await expect(button(page, '0 Fehler')).toBeVisible();
});

test('a drawing whose outline is open has no part before the repair', async ({ page }) => {
  await firstStart(page);
  await view(page, 'Zeichnen');
  await button(page, 'Datei').click();
  await chooseFile(page, 'Datei öffnen', 'halteplatte.dxf', dxf(OPEN_OUTLINE));
  await expect(page.getByText('Außenkontur offen, 0,9 mm')).toBeVisible();
  await expect(button(page, /^Aufs Blech/)).toBeDisabled();
  await button(page, '1 Stelle reparieren').click();
  await expect(page.getByText('96 × 68 mm · 5 Löcher', { exact: true })).toBeVisible();
  await expect(button(page, 'Aufs Blech')).toBeEnabled();
});

test('another machine keeps its plasma source, its table and the language', async ({ page }) => {
  await page.goto('/');
  await button(page, /^Eine andere Maschine mit FluidNC/).click();
  await page.getByRole('radio', { name: /Powermax105/ }).click();
  await expect(button(page, /^Plasmaquelle Hypertherm Powermax105 SYNC/)).toBeVisible();
  await button(page, /^Sprache/).click();
  await page.getByRole('radio', { name: 'English' }).click();
  await page.reload();
  await expect(page.getByRole('dialog')).toBeHidden();
  await button(page, 'Cut').click();
  await expect(button(page, 'Change sheet size')).toContainText('1000 × 1000');
  await expect(button(page, /^Material: Mild steel 3 mm/)).toContainText('85 A');
});

test('a 3D model as STEP: bent sheet laid flat, its bends marked before the cut', async ({ page }) => {
  await firstStart(page);
  await view(page, 'Zeichnen');
  await button(page, 'Datei').click();
  await chooseFile(page, 'Datei öffnen', 'winkel.step', readFileSync('crates/kerf-step/tests/files/u_profile.step', 'utf8'));
  await expect(page.getByRole('heading', { name: 'winkel' })).toBeVisible();
  // Bent sheet of the thickness that lies on the table is ticked by itself.
  await expect(page.getByText('3 mm dick · 2 Biegungen')).toBeVisible();
  await button(page, 'Abwicklung ansehen').click();
  await expect(page.getByText('Zuschnitt 148,5 × 120 mm')).toBeVisible();
  await expect(page.getByText('Fertig außen 40 · 80 · 40 mm')).toBeVisible();
  // A test strip says how the sheet really bends.
  await button(page, /^Genau messen/).click();
  const type = async (field: 'Maß A' | 'Maß B', value: string) => {
    await button(page, new RegExp(`^${field}`)).click();
    await expect(page.getByRole('dialog', { name: field })).toBeFocused();
    await page.keyboard.type(value);
    await page.keyboard.press('Enter');
  };
  await type('Maß A', '53');
  await type('Maß B', '57');
  await expect(button(page, /^K merken/)).toBeDisabled();
  await type('Maß B', '52,5');
  await button(page, 'K 0,38 merken').click();
  await expect(page.getByText('Zuschnitt 149 × 120 mm')).toBeVisible();
  await button(page, 'Punkte').click();
  await button(page, 'Abwicklung übernehmen').click();
  await button(page, '1 Stück aufs Blech').click();
  await view(page, 'Schneiden');
  await expect(page.getByRole('region', { name: 'Teile (1)' })).toBeVisible();
  await expect(page.getByText('4 Biegepunkte vor dem Schneiden markieren (+ im Blechbild), in „Maschine“ beim Schritt Blech.')).toBeVisible();
  await button(page, 'Prüfen und an die Maschine').click();
  await playPreview(page);
  await connectAndHome(page);
  await setUp(page);
  await button(page, 'Start').click();
  await expect(page.getByText('4 Biegepunkte sind noch nicht markiert.')).toBeVisible();
  await button(page, 'Abbrechen').click();
  await button(page, /Biegepunkte markieren/).click();
  await expect(button(page, 'B1–B4 markieren')).toBeVisible();
  await view(page, 'Zeichnen');
  // What it cannot read is said, and the model stays.
  await chooseFile(page, 'Andere Datei ›', 'kaputt.step', 'nichts');
  await expect(page.getByText('Das ist keine STEP-Datei, oder sie ist beschädigt.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'winkel' })).toBeVisible();
});
