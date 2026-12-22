/** Files from outside, another machine, the other language. */
import { FILE_WITHOUT_PROBE } from '../ui/src/lib/job/fixtures';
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
  await button(page, 'DXF-Datei').click();
  await chooseFile(page, 'DXF-Datei öffnen', 'platte.dxf', DXF);
  await expect(page.getByText(/80 × 50 mm/).first()).toBeVisible();
  await button(page, 'Aufs Blech').click();
  await view(page, 'Schneiden');
  await expect(page.getByRole('region', { name: 'Teile (1)' })).toBeVisible();
  await button(page, 'Prüfen und an die Maschine').click();
  await expect(page.getByText(/^2 Konturen/)).toBeVisible();
  await expect(button(page, '0 Fehler')).toBeVisible();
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
