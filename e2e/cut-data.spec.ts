import type { Page } from '@playwright/test';
import { button, expect, test } from './steps';

const feed = (page: Page) => button(page, /^Vorschub: /);

/** The feed typed in its keypad. */
async function setFeed(page: Page, value: number) {
  await feed(page).click();
  const pad = page.getByRole('dialog', { name: 'Vorschub' });
  await expect(pad).toBeFocused();
  await page.keyboard.type(String(value));
  await page.keyboard.press('Enter');
  await expect(pad).toBeHidden();
}

test.setTimeout(40_000);

test('dross below: the feed goes up to the table value and no further', async ({ page }) => {
  await page.goto('/?lang=de&demo&view=cut&cutdata=drossBelow');
  const help = page.getByRole('status').filter({ hasText: 'Bart unten' });
  // At the table value there is nothing faster to take, only what to look at.
  await expect(help).toContainText('schon auf dem Tabellenwert');
  await expect(help).toContainText('Schneidspannung, Düse und Elektrode');
  await expect(help.getByRole('button')).toHaveCount(0);
  const table = (await feed(page).getAttribute('aria-label'))!;
  const value = Number(table.replace(/\D/g, ''));
  // A little below it the suggestion is the table value itself.
  await setFeed(page, value - 100);
  await expect(help).toContainText('(Tabellenwert)');
  await help.getByRole('button').click();
  await expect(feed(page)).toHaveAttribute('aria-label', table);
  await expect(help).toContainText(`Vorschub jetzt ${value} mm/min`);
  // Set above it by hand: the confirmation goes, and the suggestion is the way back.
  await setFeed(page, value + 400);
  await expect(help).not.toContainText('Vorschub jetzt');
  await expect(help).toContainText('zu schnellem Schneiden');
  await expect(help).toContainText(`${value + 400} → ${value} mm/min (Tabellenwert)`);
  await help.getByRole('button').click();
  await expect(help).toContainText(`Vorschub jetzt ${value} mm/min`);
});

test('a suggestion taken over: the box names the value that was saved', async ({ page }) => {
  await page.goto('/?lang=de&demo&view=cut&cutdata=notThrough');
  const help = page.getByRole('status').filter({ hasText: 'Nicht durch' });
  const to = (await help.locator('strong.mono').innerText()).trim();
  await help.getByRole('button').click();
  await expect(help).toContainText(`Vorschub jetzt ${to} mm/min`);
  await expect(feed(page)).toHaveAttribute('aria-label', new RegExp(`^Vorschub: ${to} `));
  await button(page, 'Rückgängig').click();
  await expect(help).toContainText('Vorschlag:');
});
