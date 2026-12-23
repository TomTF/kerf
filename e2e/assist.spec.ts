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
