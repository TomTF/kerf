/** "Diktieren": the microphone at the text fields of "Teil beschreiben", with a stand-in for Windows and for the devices. */
import type { Page } from '@playwright/test';
import { button, expect, test, view } from './steps';

type Stage = { kinds: string[]; heard: string[]; opens: boolean; plug(...kinds: string[]): void };
const stage = (page: Page) => page.evaluate(() => (window as unknown as { stage: Stage }).stage.heard);

async function describePart(page: Page, kinds: string[], opens = true) {
  await page.addInitScript(
    ([kinds, opens]) => {
      const media = navigator.mediaDevices;
      const s: Stage = { kinds, heard: [], opens, plug: (...k) => ((s.kinds = k), media.dispatchEvent(new Event('devicechange'))) };
      media.enumerateDevices = async () => s.kinds.map((kind) => ({ kind }) as MediaDeviceInfo);
      Object.assign(window, { stage: s, kerfDictate: () => (s.heard.push(document.activeElement?.getAttribute('aria-label') ?? ''), s.opens) });
    },
    [kinds, opens] as const,
  );
  await page.goto('/?ai=ready');
  await view(page, 'Zeichnen');
  await button(page, 'Skizze').click();
  await button(page, /^Teil beschreiben/).click();
}
const words = (page: Page) => page.getByRole('textbox', { name: 'Teil beschreiben' });

test('without a microphone there is no button; one plugged in brings it', async ({ page }) => {
  await describePart(page, ['audiooutput']);
  await expect(words(page)).toBeVisible();
  await expect(button(page, 'Diktieren')).toHaveCount(0);
  await page.evaluate(() => (window as unknown as { stage: Stage }).stage.plug('audioinput', 'audiooutput'));
  await expect(button(page, 'Diktieren')).toBeVisible();
  await page.evaluate(() => (window as unknown as { stage: Stage }).stage.plug('audiooutput'));
  await expect(button(page, 'Diktieren')).toHaveCount(0);
});

test('it writes where the cursor is, and what is there stays', async ({ page }) => {
  await describePart(page, ['audioinput']);
  await words(page).fill('Ring außen');
  await words(page).evaluate((e: HTMLTextAreaElement) => e.setSelectionRange(5, 5));
  // Dictation runs in the field: a tap on the button must not take the cursor out of it.
  await words(page).evaluate((e) => e.addEventListener('blur', () => (window as unknown as { stage: Stage }).stage.heard.push('blur')));
  await button(page, 'Diktieren').click();
  expect(await stage(page)).toEqual(['Teil beschreiben']);
  await page.keyboard.insertText('200 ');
  await expect(words(page)).toHaveValue('Ring 200 außen');
});

test('Windows does not open it: Kerf says what else works', async ({ page }) => {
  await describePart(page, ['audioinput'], false);
  await button(page, 'Diktieren').click();
  await expect(page.getByText('Tippe ins Textfeld und versuch es noch einmal.')).toBeVisible();
});
