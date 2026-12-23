/** The browser tab has the icon of Kerf. */
import { expect, test } from './steps';

test('the tab has an icon that loads', async ({ page }) => {
  await page.goto('/');
  const href = await page.locator('link[rel="icon"]').evaluate((e) => (e as HTMLLinkElement).href);
  const r = await page.request.get(href);
  expect(r.status()).toBe(200);
  expect(r.headers()['content-type']).toContain('image/svg+xml');
});
