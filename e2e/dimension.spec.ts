/** "Bemaßen" (Design-Konzept 22): one tap gives a size, a second the one between; moving, contradictions, brackets. */
import { expect, test, type Page } from '@playwright/test';

test.setTimeout(30_000);

type Con = { id: number; kind: string; e: number; f?: number; value?: number; dir?: string; rim?: boolean; lay?: object };

/** A plate 160 × 90 with its corner cut at 45° and two holes; the second is free. */
function plate() {
  const pts = [[0, 0], [160, 0], [160, 70], [140, 90], [0, 90], [45, 45], [110, 30]].map(([x, y], i) => ({ id: i + 1, x, y }));
  const line = (id: number, a: number, b: number) => ({ id, kind: 'line', a, b });
  const ents = [line(11, 1, 2), line(12, 2, 3), line(13, 3, 4), line(14, 4, 5), line(15, 5, 1), { id: 16, kind: 'circle', c: 6, r: 15 }, { id: 17, kind: 'circle', c: 7, r: 10 }];
  const cons = [
    { id: 21, kind: 'horizontal', e: 11 },
    { id: 22, kind: 'vertical', e: 12 },
    { id: 23, kind: 'horizontal', e: 14 },
    { id: 24, kind: 'vertical', e: 15 },
    { id: 25, kind: 'length', e: 11, value: 160 },
    { id: 26, kind: 'length', e: 15, value: 90 },
    { id: 27, kind: 'length', e: 12, value: 70 },
    { id: 28, kind: 'angle', e: 13, value: 45, side: -1 },
    { id: 29, kind: 'radius', e: 16, value: 15 },
    { id: 30, kind: 'distance', e: 15, f: 16, value: 45, side: 1 },
    { id: 31, kind: 'distance', e: 11, f: 16, value: 45, side: 1 },
  ];
  return { pts, ents, cons, pats: [], next: 40 };
}

/** Drawn on the grid, no size yet: a gusset 65 × 50 with a hole. */
function drawn() {
  const pts = [[0, 0], [65, 0], [50, 30], [50, 50], [20, 50], [0, 40], [20, 30]].map(([x, y], i) => ({ id: i + 1, x, y }));
  const ents = [1, 2, 3, 4, 5, 6].map((a) => ({ id: 10 + a, kind: 'line', a, b: (a % 6) + 1 }) as object);
  const cons = [11, 14].map((e, i) => ({ id: 21 + i, kind: 'horizontal', e })).concat([13, 16].map((e, i) => ({ id: 23 + i, kind: 'vertical', e })));
  return { pts, ents: [...ents, { id: 17, kind: 'circle', c: 7, r: 7 }], cons, pats: [], next: 40 };
}

async function open(page: Page, tool: string, s: object = plate()) {
  await page.addInitScript((s) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('kerf.sketch', JSON.stringify(s));
  }, s);
  await page.goto('/?view=draw&lang=de');
  await page.getByRole('button', { name: 'Skizze', exact: true }).click();
  await expect(page.locator('svg.canvas > g[transform]').first()).toBeVisible();
  await button(page, tool).click();
}
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
async function tap(page: Page, x: number, y: number) {
  const p = await page.evaluate(
    ([x, y]) => {
      const m = document.querySelector<SVGGElement>('svg.canvas > g[transform]')!.getScreenCTM()!;
      return { x: m.a * x! + m.e, y: m.d * y! + m.f };
    },
    [x, y],
  );
  await page.mouse.click(p.x, p.y);
}
const number = (page: Page, text: string) => page.locator('svg.canvas text.size').getByText(text, { exact: true });
async function centre(page: Page, text: string) {
  const b = (await number(page, text).boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}
const cons = (page: Page): Promise<Con[]> => page.evaluate(() => JSON.parse(localStorage.getItem('kerf.sketch')!).cons);
const point = (page: Page, id: number) => page.evaluate((id) => JSON.parse(localStorage.getItem('kerf.sketch')!).pts.find((p: { id: number }) => p.id === id), id);

test('a hole gets its diameter, the next tap takes it over', async ({ page }) => {
  await open(page, 'Bemaßen');
  await tap(page, 110, 30);
  await expect(page.getByRole('heading', { name: 'Durchmesser' })).toBeVisible();
  await page.keyboard.type('24');
  await expect(number(page, '⌀24')).toBeVisible();
  // Another tap takes the number and starts a new size, not the one between the two.
  await tap(page, 45, 45);
  await expect(page.getByText('⌀24 übernommen')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Durchmesser' })).toBeVisible();
  await expect.poll(async () => (await cons(page)).find((c) => c.e === 17)?.value).toBe(12);
  await button(page, 'Rückgängig').last().click();
  await expect.poll(async () => (await cons(page)).some((c) => c.e === 17)).toBe(false);
});

test('undo wipes the number typed first; another tool takes it', async ({ page }) => {
  await open(page, 'Bemaßen');
  await tap(page, 110, 30);
  await page.keyboard.type('24');
  await button(page, 'Rückgängig').first().click();
  await expect(number(page, '⌀24')).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Durchmesser' })).toBeVisible();
  await page.keyboard.type('26');
  await button(page, 'Auswählen').click();
  await expect(page.getByText('⌀26 übernommen')).toBeVisible();
  await expect.poll(async () => (await cons(page)).find((c) => c.e === 17)?.value).toBe(13);
});

test('two holes: level, upright, rim to rim; only the second moves', async ({ page }) => {
  await open(page, 'Bemaßen');
  await tap(page, 45, 45);
  await tap(page, 110, 30);
  await expect(page.getByText('Das zweite Loch bewegt sich.')).toBeVisible();
  await expect(page.getByRole('radio', { name: /Waagrecht/ })).toBeChecked();
  await page.keyboard.type('70');
  await button(page, 'Übernehmen').click();
  await expect.poll(async () => (await point(page, 7)).x).toBeCloseTo(115, 3);
  expect((await point(page, 6)).x).toBeCloseTo(45, 3);
  // The pair stays: the other way right after.
  await page.getByRole('radio', { name: /Senkrecht/ }).click();
  await page.keyboard.type('20');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await point(page, 7)).y).toBeCloseTo(25, 3);
  await page.getByRole('radio', { name: /Waagrecht/ }).click();
  await page.getByRole('radio', { name: 'Rand zu Rand' }).click();
  await expect(page.getByRole('radio', { name: /Senkrecht.*überlappt/ })).toBeDisabled();
  await page.keyboard.type('50');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await cons(page)).filter((c) => c.kind === 'span').map((c) => [c.dir, !!c.rim, c.value])).toEqual([['x', true, 50], ['y', false, 20]]);
  expect((await point(page, 7)).x).toBeCloseTo(120, 3);
});

test('a corner waits for the second target', async ({ page }) => {
  await open(page, 'Bemaßen');
  await tap(page, 160, 0);
  await expect(page.getByText('Ecke rechts unten gewählt.')).toBeVisible();
  await tap(page, 110, 30);
  await expect(page.getByRole('heading', { name: 'Abstand Ecke zum Loch' })).toBeVisible();
  await page.keyboard.type('60');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await point(page, 7)).x).toBeCloseTo(100, 3);
});

test('a value that does not go: what stands against it, and the number is tried again', async ({ page }) => {
  await open(page, 'Auswählen');
  const p = await centre(page, '70');
  await page.mouse.click(p.x, p.y);
  await expect(page.getByRole('heading', { name: 'Länge rechts' })).toBeVisible();
  await page.keyboard.type('95');
  await page.keyboard.press('Enter');
  await expect(page.getByText('95 geht nicht zusammen mit:')).toBeVisible();
  await button(page, /90.*Länge links.*ändern/).click();
  await expect(page.getByText('Danach wird 95 noch einmal versucht.')).toBeVisible();
  await page.keyboard.type('120');
  await page.keyboard.press('Enter');
  await expect(page.getByText(/Jetzt geht es/)).toBeVisible();
  await expect.poll(async () => (await cons(page)).filter((c) => [26, 27].includes(c.id)).map((c) => c.value)).toEqual([120, 95]);
});

test('a size that follows is shown in brackets, or set once another goes', async ({ page }) => {
  await open(page, 'Bemaßen');
  await tap(page, 70, 90);
  await expect(page.getByText('Ergibt sich aus den 4 umrandeten Maßen.')).toBeVisible();
  await button(page, 'In Klammern').click();
  await expect(number(page, '(140)')).toBeVisible();
  await tap(page, 70, 90);
  await button(page, /45°.*löschen/).click();
  await page.keyboard.type('130');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await point(page, 4)).x).toBeCloseTo(130, 3);
  await expect(number(page, '(140)')).toBeHidden();
});

test('a number is moved to the other side and back, and deleted', async ({ page }) => {
  await open(page, 'Bemaßen');
  const from = await centre(page, '160');
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 10, from.y - 150, { steps: 4 });
  await page.mouse.move(from.x + 10, from.y - 420, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await cons(page)).find((c) => c.id === 25)?.lay).toMatchObject({ side: 1 });
  await button(page, 'Zurück an seinen Platz').click();
  await expect.poll(async () => (await cons(page)).find((c) => c.id === 25)?.lay).toBeUndefined();
  const p = await centre(page, '160');
  await page.mouse.click(p.x, p.y);
  await button(page, 'Maß löschen').click();
  await expect(page.getByText('160 gelöscht')).toBeVisible();
  await expect.poll(async () => (await cons(page)).some((c) => c.id === 25)).toBe(false);
});

test('the first size takes the whole sketch along, the next one leaves it', async ({ page }) => {
  await open(page, 'Bemaßen', drawn());
  await tap(page, 0, 20);
  await page.keyboard.type('200');
  await button(page, 'Übernehmen').click();
  await expect(page.getByText('Beim ersten Maß ändert sich die ganze Skizze mit.')).toBeVisible();
  await expect(number(page, '200')).toBeVisible();
  await expect.poll(async () => (await point(page, 4)).x).toBeCloseTo(250);
  expect((await point(page, 2)).x).toBeCloseTo(325);
  await tap(page, 100, 0);
  await page.keyboard.type('300');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await point(page, 2)).x).toBeCloseTo(300);
  expect((await point(page, 6)).y).toBeCloseTo(200);
  expect((await point(page, 4)).x).toBeCloseTo(250);
});

test('undo of the first size brings the sketch back into view', async ({ page }) => {
  await open(page, 'Bemaßen', drawn());
  const wide = async () => (await page.locator('svg.canvas > g[transform]').first().boundingBox())!.width;
  await tap(page, 0, 20);
  await expect(page.getByText('Erstes Maß: Alles ändert sich mit.')).toBeVisible();
  const before = await wide();
  await page.keyboard.type('200');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await point(page, 6)).y).toBeCloseTo(200);
  await button(page, 'Rückgängig').first().click();
  await expect.poll(async () => (await point(page, 6)).y).toBeCloseTo(40);
  await expect.poll(async () => Math.abs((await wide()) / before - 1)).toBeLessThan(0.1);
});

test('a number typed over one that did not go is the one that is set', async ({ page }) => {
  await open(page, 'Bemaßen');
  await tap(page, 160, 20);
  await page.keyboard.type('95');
  await button(page, 'Übernehmen').click();
  await expect(page.getByText('95 geht nicht zusammen mit:')).toBeVisible();
  await page.keyboard.type('60');
  await button(page, 'Übernehmen').click();
  await expect.poll(async () => (await cons(page)).find((c) => c.id === 27)?.value).toBe(60);
});
