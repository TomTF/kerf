/** The theme: chosen under Einstellungen, kept for the next start, followed by the pictures. */
import type { Page } from '@playwright/test';
import { addPart, button, connectAndHome, expect, firstStart, planAndPreview, test, view } from './steps';

const shown = (page: Page) => page.evaluate(() => document.documentElement.dataset.theme);
const choose = async (page: Page, name: RegExp) => {
  await view(page, 'Optionen');
  await button(page, /^Darstellung/).click();
  await page.getByRole('radio', { name }).click();
};
/** The colour behind the job picture (drawn on a canvas), at its lower left corner, as r+g+b. */
const behind = (page: Page) =>
  page.evaluate(() => {
    const c = document.querySelector('canvas')!;
    return [...c.getContext('2d')!.getImageData(3, c.height - 12, 1, 1).data.slice(0, 3)].reduce((a, b) => a + b, 0);
  });

test('is dark at first, and the choice holds at once and after a reload', async ({ page }) => {
  await firstStart(page);
  expect(await shown(page)).toBe('dark');
  await choose(page, /^Hell/);
  expect(await shown(page)).toBe('light');
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(238, 241, 245)');
  // The start screen has it before the app loads.
  await page.reload({ waitUntil: 'commit' });
  await expect.poll(() => shown(page)).toBe('light');
  await expect(page.getByRole('navigation', { name: 'Hauptbereiche' })).toBeVisible();
  expect(await shown(page)).toBe('light');
});

test('as the system follows a change while the app is open', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await firstStart(page);
  await choose(page, /^Wie das System/);
  expect(await shown(page)).toBe('dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect.poll(() => shown(page)).toBe('light');
  await expect(button(page, /^Darstellung/)).toContainText('Wie das System · Hell');
});

test('reaches the job picture too, when it changes in front of it', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await firstStart(page);
  await choose(page, /^Wie das System/);
  await addPart(page, 'Ring');
  await connectAndHome(page);
  await planAndPreview(page);
  await expect(page.locator('canvas').first()).toBeVisible();
  await expect.poll(() => behind(page)).toBeLessThan(150);
  await page.emulateMedia({ colorScheme: 'light' });
  await expect.poll(() => behind(page)).toBeGreaterThan(600);
});
