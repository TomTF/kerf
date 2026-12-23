/** "KI-Unterstützung": nothing of it while it is off, and from words to a sketch with it on (`?ai=…`, a stand-in for the provider). */
import type { Page } from '@playwright/test';
import { button, expect, firstStart, test, view } from './steps';

/** Every address the page asks for, but its own files. */
function outside(page: Page): string[] {
  const seen: string[] = [];
  page.on('request', (r) => {
    if (!/^(http:\/\/localhost:4173\/|data:|blob:)/.test(r.url())) seen.push(r.url());
  });
  return seen;
}

/** A page with preview params starts without the question for the machine. */
async function open(page: Page, query: string) {
  if (!query) return firstStart(page);
  await page.goto(`/${query}`);
}

async function openSketch(page: Page) {
  await view(page, 'Zeichnen');
  await button(page, 'Skizze').click();
}

/** Every view and mode, and what of the support is in the page there. */
async function traces(page: Page): Promise<string[]> {
  const found: string[] = [];
  const look = async (where: string) => {
    const text = await page.locator('body').innerText();
    const names = await page.locator('[aria-label], [title], [placeholder]').evaluateAll((all) => all.map((e) => ['aria-label', 'title', 'placeholder'].map((a) => e.getAttribute(a) ?? '').join(' ')).join('\n'));
    if (/\bKI\b|KI-|beschreiben|Vorschlag zeichnen|Anbieter/i.test(`${text}\n${names}`)) found.push(where);
  };
  for (const v of ['Schneiden', 'Maschine', 'Bibliothek', 'Zeichnen'] as const) {
    await view(page, v);
    await look(v);
  }
  for (const mode of ['Vorlage', 'Skizze', 'Text', 'Datei']) {
    await button(page, mode).click();
    await look(mode);
  }
  return found;
}

test('the web demo knows nothing of it', async ({ page }) => {
  const seen = outside(page);
  await open(page, '');
  expect(await traces(page)).toEqual([]);
  await view(page, 'Optionen');
  await expect(page.getByRole('navigation', { name: 'Einstellungen' })).not.toContainText('KI');
  expect(seen).toEqual([]);
});

test('a published page has no field for a key, whatever its address says', async ({ page }) => {
  // The same build under another name, as on GitHub Pages.
  await page.route('https://demo.test/**', async (r) => r.fulfill({ response: await r.fetch({ url: r.request().url().replace('https://demo.test', 'http://localhost:4173') }) }));
  for (const how of ['off', 'ready', 'kept']) {
    await page.goto(`https://demo.test/?ai=${how}`);
    expect(await traces(page)).toEqual([]);
    await view(page, 'Optionen');
    await expect(page.getByRole('navigation', { name: 'Einstellungen' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Einstellungen' })).not.toContainText('KI');
    await expect(page.locator('input[type=password]')).toHaveCount(0);
  }
});

test('off from the start: only its line in the settings', async ({ page }) => {
  await open(page, '?ai=off');
  expect(await traces(page)).toEqual([]);
  await view(page, 'Optionen');
  await button(page, /^KI-Unterstützung/).click();
  await expect(button(page, /^KI-Unterstützung/)).toContainText('Aus');
  // On without a key: still nothing elsewhere.
  await page.getByRole('switch', { name: /^Einschalten/ }).click();
  await page.getByRole('radio', { name: /^OpenAI/ }).click();
  await expect(button(page, /^KI-Unterstützung/)).toContainText('Schlüssel fehlt');
  expect(await traces(page)).toEqual([]);
  // A key that is refused changes nothing, one that is accepted does.
  await view(page, 'Optionen');
  await button(page, /^KI-Unterstützung/).click();
  await page.getByLabel('Schlüssel für OpenAI').fill('falsch');
  await button(page, 'Prüfen').click();
  await expect(page.getByText('OpenAI nimmt den Schlüssel nicht an.')).toBeVisible();
  await page.getByLabel('Schlüssel für OpenAI').fill('sk-richtig-1234');
  await button(page, 'Prüfen').click();
  await expect(page.getByText(/^Schlüssel gilt, geprüft heute/)).toBeVisible();
  await openSketch(page);
  await expect(button(page, /^Teil beschreiben/)).toBeVisible();
  // Off again: gone at once, the key can still be removed.
  await view(page, 'Optionen');
  await button(page, /^KI-Unterstützung/).click();
  await page.getByRole('switch', { name: /^Einschalten/ }).click();
  await button(page, 'Entfernen ›').click();
  await button(page, 'Löschen').click();
  await expect(page.getByText('Gespeichert')).toBeHidden();
  expect(await traces(page)).toEqual([]);
});

test('from words to a sketch, every assumption ticked first', async ({ page }) => {
  await open(page, '?ai=ready');
  await openSketch(page);
  await button(page, /^Teil beschreiben/).click();
  await page.getByRole('textbox', { name: 'Teil beschreiben' }).fill('Flansch 350, innen 100, 8 Löcher für M24 auf Teilkreis 240, das Loch rechts oben weglassen');
  await button(page, 'Vorschlag zeichnen').click();
  await page.clock.runFor(1000);
  await expect(page.getByText('noch nicht in der Skizze')).toBeVisible();
  await expect(button(page, 'Linie')).toBeDisabled();
  const take = button(page, /^Übernehmen/);
  await expect(take).toContainText('noch 3 prüfen');
  await page.getByRole('checkbox', { name: /^Löcher/ }).click();
  // A size changed is one ticked.
  await button(page, 'Erstes Loch: 0 °').click();
  await page.keyboard.type('10');
  await button(page, 'Übernehmen').last().click();
  await expect(take).toContainText('noch 1 prüfen');
  await page.getByRole('checkbox', { name: /^350 ist das Außenmaß/ }).click();
  await take.click();
  await expect(page.getByText('Der Vorschlag ist jetzt deine Skizze.')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Name' })).toHaveValue('Flansch 350');
  await expect(button(page, 'Aufs Blech')).toBeEnabled();
  await button(page, 'Rückgängig').first().click();
  await expect(button(page, /^Aufs Blech/)).toContainText('erst zeichnen');
});

test('asks back, and a proposal waits while the operator draws on', async ({ page }) => {
  await open(page, '?ai=ready');
  await openSketch(page);
  await button(page, /^Teil beschreiben/).click();
  await page.getByRole('textbox', { name: 'Teil beschreiben' }).fill('Lasche 60 x 120, zwei Löcher für M10');
  await button(page, 'Vorschlag zeichnen').click();
  await page.clock.runFor(1000);
  await expect(page.getByText('Wie weit sind die Löcher vom Rand weg?')).toBeVisible();
  await button(page, '20 mm').click();
  // Meanwhile elsewhere: only a notice.
  await view(page, 'Schneiden');
  await page.clock.runFor(1000);
  await expect(page.getByText('Der Vorschlag für dein Teil ist fertig.')).toBeVisible();
  await button(page, 'Ansehen').click();
  await expect(page.getByText('noch nicht in der Skizze')).toBeVisible();
  // The middle was never spoken of: Kerf lists it, though the model did not.
  await expect(page.getByRole('checkbox', { name: /Mitte ab links/ })).toBeVisible();
  await button(page, 'Verwerfen').click();
  await expect(page.getByRole('textbox', { name: 'Teil beschreiben' })).toHaveValue('Lasche 60 x 120, zwei Löcher für M10');
});

/** A picture as a phone writes it: a JPEG with its place and time in the EXIF part. */
async function phonePhoto(page: Page): Promise<Buffer> {
  const plain = await page.screenshot({ type: 'jpeg', quality: 60 });
  const exif = Buffer.from('Exif\0\0MM\0*GPS 48.2 16.3', 'latin1');
  const head = Buffer.from([0xff, 0xe1, 0, exif.length + 2]);
  return Buffer.concat([plain.subarray(0, 2), head, exif, plain.subarray(2)]);
}

test('from a photo to a sketch: every size read is ticked, one read wrong is put right', async ({ page }) => {
  const seen = outside(page);
  await open(page, '?ai=ready');
  await openSketch(page);
  await button(page, /^Teil beschreiben/).click();
  await expect(button(page, 'Vorschlag zeichnen')).toBeDisabled();
  await page.locator('input[type=file][accept="image/*"]').setInputFiles({ name: 'IMG_1.jpg', mimeType: 'image/jpeg', buffer: await phonePhoto(page) });
  await expect(button(page, 'Foto groß zeigen')).toBeVisible();
  await expect(page.getByText('Foto und Text gehen dafür übers Internet an Anthropic.')).toBeVisible();
  // What goes along is the picture only, not what the phone wrote into the file.
  const sent = Buffer.from((await page.getByRole('img', { name: 'Foto zum Teil' }).getAttribute('src'))!.split(',')[1]!, 'base64').toString('latin1');
  expect(sent).not.toContain('Exif');
  expect(sent).not.toContain('GPS');

  await button(page, 'Vorschlag zeichnen').click();
  await page.clock.runFor(1000);
  await expect(page.getByText('noch nicht in der Skizze')).toBeVisible();
  const take = button(page, /^Übernehmen/);
  await expect(take).toContainText('noch 6 prüfen');
  await expect(page.getByRole('checkbox', { name: '15 Löcher: Mitte ab links, Mitte ab unten' })).toBeVisible();
  // Large over the drawing, the list stays in reach.
  await button(page, 'Foto groß zeigen').click();
  await expect(page.getByRole('img', { name: 'Foto zum Teil' })).toHaveCount(2);
  await page.getByRole('checkbox', { name: /^200/ }).click();
  await button(page, 'Foto wieder klein').first().click();
  await expect(page.getByRole('img', { name: 'Foto zum Teil' })).toHaveCount(1);

  await button(page, '4x ⌀9: falsch gelesen').click();
  await expect(button(page, 'Neu zeichnen')).toBeDisabled();
  await page.keyboard.type('8');
  await button(page, 'Neu zeichnen').click();
  await page.clock.runFor(1000);
  await expect(page.getByText('Auf dem Foto steht 8 statt 4x ⌀9')).toBeVisible();
  // What was ticked before stays so.
  await expect(page.getByRole('checkbox', { name: /^200/ })).toBeChecked();
  for (const box of await page.getByRole('checkbox', { checked: false }).all().then((all) => all.reverse())) await box.click();
  await take.click();
  await expect(page.getByText('Der Vorschlag ist jetzt deine Skizze.')).toBeVisible();
  await expect(button(page, 'Aufs Blech')).toBeEnabled();
  expect(seen).toEqual([]);
});

test('a photo dropped or pasted, and a file that is none', async ({ page }) => {
  await open(page, '?ai=ready');
  await openSketch(page);
  await button(page, /^Teil beschreiben/).click();
  const bytes = [...(await phonePhoto(page))];
  const give = (how: 'drop' | 'paste', type: string, data: number[]) =>
    page.evaluate(
      ([how, type, data]) => {
        const files = new DataTransfer();
        files.items.add(new File([new Uint8Array(data)], 'x', { type }));
        if (how === 'paste') return void window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: files, cancelable: true }));
        for (const name of ['dragover', 'drop']) if (window.dispatchEvent(new DragEvent(name, { dataTransfer: files, cancelable: true }))) throw new Error(`${name} left to the browser`);
      },
      [how, type, data] as const,
    );
  const photo = page.getByRole('img', { name: 'Foto zum Teil' });
  await give('drop', 'image/jpeg', bytes);
  await expect(photo).toBeVisible();
  await button(page, 'Ohne Foto').click();
  await expect(photo).toBeHidden();
  await give('paste', 'image/jpeg', bytes);
  await expect(photo).toBeVisible();
  await button(page, 'Ohne Foto').click();
  // Neither a picture that cannot be read nor another file is taken, and Kerf stays.
  await give('drop', 'image/heic', [1, 2, 3]);
  await expect(page.getByText('Dieses Bild kann Kerf nicht öffnen.')).toBeVisible();
  await view(page, 'Schneiden');
  await give('drop', 'text/plain', [65]);
  await expect(page.getByRole('navigation', { name: 'Hauptbereiche' })).toBeVisible();
});

test('a model that takes no photos', async ({ page }) => {
  await open(page, '?ai=ready-photo');
  await openSketch(page);
  await button(page, /^Teil beschreiben/).click();
  await page.locator('input[type=file][accept="image/*"]').setInputFiles({ name: 'a.jpg', mimeType: 'image/jpeg', buffer: await phonePhoto(page) });
  await button(page, 'Vorschlag zeichnen').click();
  await page.clock.runFor(1000);
  await expect(page.getByText('Dieses Modell kann keine Fotos lesen.')).toBeVisible();
  await button(page, 'Optionen').last().click();
  await expect(page.getByRole('heading', { name: 'KI-Unterstützung' })).toBeVisible();
});
