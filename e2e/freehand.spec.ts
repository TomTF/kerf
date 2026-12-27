/** "Freihand" (Design-Konzept 20c): rough strokes become shapes, their sizes are typed one after the other. */
import { expect, test, type Page } from '@playwright/test';

test.setTimeout(30_000);

type P = [number, number];
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
const saved = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('kerf.sketch') ?? '{}'));

async function open(page: Page) {
  await page.goto('/?view=draw');
  await button(page, 'Skizze').click();
  await expect(page.locator('svg.canvas')).toBeVisible();
  await button(page, 'Freihand').click();
}

/** Draws with a slightly unsteady hand; places in points from the middle of the drawing, y down. */
async function draw(page: Page, v: P[]) {
  const b = (await page.locator('svg.canvas').boundingBox())!;
  const [cx, cy] = [b.x + b.width / 2, b.y + b.height / 2];
  const pts = v.slice(1).flatMap(([x, y], i) => {
    const [a, c] = v[i]!;
    const n = Math.max(1, Math.round(Math.hypot(x - a, y - c) / 8));
    return Array.from({ length: n + 1 }, (_, k): P => [a + ((x - a) * k) / n, c + ((y - c) * k) / n]);
  });
  const shaky = pts.map(([x, y], i): P => [cx + x + 1.8 * Math.sin(i * 0.31), cy + y + 1.8 * Math.cos(i * 0.23)]);
  await page.mouse.move(...shaky[0]!);
  await page.mouse.down();
  for (const p of shaky) await page.mouse.move(...p);
  await page.mouse.up();
}
const ring = (x: number, y: number, r: number): P[] => Array.from({ length: 41 }, (_, k) => [x + r * Math.cos((k / 40) * 6.2), y + r * Math.sin((k / 40) * 6.2)]);
const RECT: P[] = [[-200, -130], [200, -124], [204, 130], [-198, 134], [-201, -126]];

test('a rough rectangle with a hole gets its sizes one after the other', async ({ page }) => {
  await open(page);
  await draw(page, RECT);
  await expect(page.getByText('Verstanden: Rechteck')).toBeVisible();
  await draw(page, ring(-120, 60, 34));
  await expect(page.getByText('Verstanden: Kreis')).toBeVisible();
  await button(page, /^Maße eingeben/).click();
  const status = page.getByText(/^Maß \d von \d/);
  for (const [n, name, v] of [[1, 'Breite des Rechtecks', '300'], [2, 'Höhe des Rechtecks', '200'], [3, 'Durchmesser des Lochs', '14'], [4, 'Lochmitte von links', '30'], [5, 'Lochmitte von unten', '40']] as const) {
    await expect(status).toContainText(`Maß ${n} von 5`);
    await expect(page.getByRole('heading', { name })).toBeVisible();
    await expect(button(page, 'Weiter')).toBeDisabled();
    await page.keyboard.type(v);
    await button(page, 'Weiter').click();
  }
  // Back with the finger, nothing open any more.
  await expect(button(page, 'Freihand')).toHaveAttribute('aria-pressed', 'true');
  await expect(button(page, /^Maße eingeben/)).toBeHidden();
  const s = await saved(page);
  expect(s.ents.map((e: { kind: string }) => e.kind)).toEqual(['line', 'line', 'line', 'line', 'circle']);
  expect(s.ents[4].r).toBeCloseTo(7);
  expect(s.rough).toBeUndefined();
});

test('taken for something else, and taken back in one step', async ({ page }) => {
  await open(page);
  await draw(page, RECT);
  await button(page, /^Doch anders/).click();
  await page.getByRole('menuitemradio', { name: 'Rechteck, runde Ecken' }).click();
  await expect(page.getByText('Verstanden: Rechteck, runde Ecken')).toBeVisible();
  await expect.poll(async () => (await saved(page)).corners?.length).toBe(4);
  await button(page, /^Rückgängig/).click();
  await expect.poll(async () => (await saved(page)).ents?.length ?? 0).toBe(0);
  await expect(page.getByText('Verstanden:')).toBeHidden();
});

test('a second finger moves the picture and draws nothing', async ({ page }) => {
  await open(page);
  await page.locator('svg.canvas').evaluate((svg) => {
    const b = svg.getBoundingClientRect();
    const fire = (type: string, id: number, x: number, y: number) =>
      svg.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', isPrimary: id === 1, bubbles: true, clientX: b.x + x, clientY: b.y + y, button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' ? 0 : 1 }));
    svg.setPointerCapture = () => {};
    fire('pointerdown', 1, 200, 200);
    for (let i = 0; i < 20; i++) fire('pointermove', 1, 200 + i * 5, 200);
    fire('pointerdown', 2, 400, 300);
    for (let i = 0; i < 20; i++) fire('pointermove', 2, 400 + i * 5, 300);
    fire('pointerup', 2, 500, 300);
    fire('pointerup', 1, 300, 200);
  });
  await expect(page.getByText('Verstanden:')).toBeHidden();
  expect((await saved(page)).ents ?? []).toHaveLength(0);
});
