/**
 * What the tests do at the app, in the words the operator reads. The clock of the page is ours
 * (`pass`): the simulator runs in real time, and a test need not wait for it.
 */
import { expect, test as base, type Locator, type Page } from '@playwright/test';

/** A page with its own clock; an error thrown in the page fails the test. */
export const test = base.extend({
  page: async ({ page }, use) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.clock.install();
    await use(page);
    expect(errors, 'errors in the page').toEqual([]);
  },
});
export { expect };

/** A button by its whole name, or by a part of it. */
export const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });

/** The view behind a button of the main navigation. */
export const view = (page: Page, name: 'Zeichnen' | 'Schneiden' | 'Maschine' | 'Bibliothek' | 'Optionen') =>
  page.getByRole('navigation', { name: 'Hauptbereiche' }).getByRole('button', { name }).click();

/** The controller's state in the bar at the bottom. */
export const state = (page: Page, name: 'Gesperrt' | 'Bereit' | 'Pause' | 'Unterbrochen') =>
  page.getByRole('contentinfo').getByRole('button', { name: new RegExp(`^Simulator.*${name}$`) });

/** First start in German with Kerf's own machine. */
export async function firstStart(page: Page) {
  await page.goto('/');
  await button(page, /^Elecrow Corgi/).click();
  await expect(page.getByRole('dialog')).toBeHidden();
}

/** Puts a template with its preset sizes on the sheet. */
export async function addPart(page: Page, template: string, pieces = 1) {
  await view(page, 'Zeichnen');
  await button(page, template).click();
  for (let i = 1; i < pieces; i++) await button(page, 'Stück: eins mehr').click();
  await button(page, 'Aufs Blech').click();
  await expect(page.getByRole('status').getByText(/auf dem Blech\.$/)).toBeVisible();
}

/** Homes the machine; with a job interrupted it stays "Unterbrochen" afterwards. */
export async function home(page: Page, then: Parameters<typeof state>[1] = 'Bereit') {
  await button(page, 'Referenzfahrt').click();
  await until(page, state(page, then), 40);
}

/** Connects the simulator and homes it. */
export async function connectAndHome(page: Page) {
  await view(page, 'Maschine');
  await button(page, /^Ohne Maschine ausprobieren/).click();
  await expect(state(page, 'Gesperrt')).toBeVisible();
  await home(page);
}

/** Plays the preview to its end and goes back to the machine. */
export async function playPreview(page: Page) {
  await page.getByRole('radio', { name: '50×' }).click();
  await button(page, 'Vorschau abspielen').click();
  await pass(page, 5);
  await button(page, 'Weiter zur Maschine').click();
}

/** Plans the sheet and looks at the preview. */
export async function planAndPreview(page: Page) {
  await view(page, 'Schneiden');
  await button(page, 'Prüfen und an die Maschine').click();
  await playPreview(page);
}

/** Corner, surface and cut voltage: afterwards the start is free. */
export async function setUp(page: Page) {
  await button(page, 'X+ fahren').click();
  await button(page, 'Y+ fahren').click();
  await pass(page, 2);
  await button(page, 'Ecke hier').click();
  await button(page, 'Antasten').click();
  const probing = button(page, 'Z wird angetastet …');
  await expect(probing).toBeVisible();
  await until(page, probing, 40, false);
  const volts = button(page, /^Auf \d+ V$/);
  if (await volts.isVisible()) await volts.click();
  await expect(page.getByText('4 von 4 erledigt')).toBeVisible();
}

/** Start and its question. */
export async function start(page: Page) {
  await button(page, 'Start').click();
  await button(page, 'Simulieren').click();
  await expect(page.getByRole('region', { name: 'Job läuft' })).toBeVisible();
}

/** Stopp and Pause stand in the bar at the bottom of every view. */
export const bar = (page: Page, name: 'Stopp' | 'Pause' | 'Weiter') => page.getByRole('contentinfo').getByRole('button', { name, exact: true });

/** Answers the file dialog that `open` brings up. */
export async function chooseFile(page: Page, open: string, name: string, text: string) {
  const chooser = page.waitForEvent('filechooser');
  await button(page, open).click();
  await (await chooser).setFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(text) });
}

/** Lets `seconds` pass at once. One at a time: the simulator catches up two seconds at most (sim.ts). */
export async function pass(page: Page, seconds: number) {
  for (let i = 0; i < seconds; i++) await page.clock.fastForward(1000);
}

/** Lets the time pass until `what` shows (or is gone), `most` seconds of the machine's time. */
export async function until(page: Page, what: Locator, most: number, shows = true) {
  for (let i = 0; i < most && (await what.isVisible()) !== shows; i++) await pass(page, 1);
  await expect(what).toBeVisible({ visible: shows });
}
