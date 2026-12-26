/** The tools of the sketch (Design-Konzept 20b): corners, mirror, moving an outline, screw holes, trimming. */
import { expect, test, type Page } from '@playwright/test';

test.setTimeout(30_000);

type Pt = [number, number];

/** An outline with its lengths and circles held equal, as the app keeps it. */
function sketch(pts: Pt[], o: { open?: boolean; circles?: [number, number, number][]; lengths?: number[] } = {}) {
  let next = 1;
  const out = { pts: [] as object[], ents: [] as object[], cons: [] as object[], pats: [], next: 0 };
  const ids = pts.map(([x, y]) => {
    out.pts.push({ id: next, x, y });
    return next++;
  });
  for (let i = 0; i < pts.length - (o.open ? 1 : 0); i++) {
    const j = (i + 1) % pts.length;
    const [p, q] = [pts[i]!, pts[j]!];
    const e = next++;
    out.ents.push({ id: e, kind: 'line', a: ids[i], b: ids[j] });
    if (p[1] === q[1]) out.cons.push({ id: next++, kind: 'horizontal', e });
    if (p[0] === q[0]) out.cons.push({ id: next++, kind: 'vertical', e });
    if (!o.lengths || o.lengths.includes(i)) out.cons.push({ id: next++, kind: 'length', e, value: Math.hypot(p[0] - q[0], p[1] - q[1]) });
  }
  let first = 0;
  for (const [x, y, d] of o.circles ?? []) {
    const c = next++;
    out.pts.push({ id: c, x, y });
    const e = next++;
    out.ents.push({ id: e, kind: 'circle', c, r: d / 2 });
    out.cons.push(first ? { id: next++, kind: 'equal', e: first, f: e } : { id: next++, kind: 'radius', e, value: d / 2 });
    first ||= e;
  }
  out.next = next;
  return out;
}

const RECT: Pt[] = [[0, 0], [160, 0], [160, 110], [0, 110]];

async function open(page: Page, s: object) {
  await page.addInitScript((s) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('kerf.sketch', JSON.stringify(s));
  }, s);
  await page.goto('/?view=draw');
  await page.getByRole('button', { name: 'Skizze', exact: true }).click();
  await expect(page.locator('svg.canvas > g[transform]').first()).toBeVisible();
  await button(page, 'Auswählen').click();
}

/** A place of the drawing (mm) on the screen, from the transform of the filled part. */
const at = (page: Page, x: number, y: number) =>
  page.evaluate(
    ([x, y]) => {
      const svg = document.querySelector<SVGSVGElement>('svg.canvas')!;
      const m = svg.querySelector<SVGGElement>(':scope > g[transform]')!.transform.baseVal.consolidate()!.matrix;
      const r = svg.getBoundingClientRect();
      return { x: r.left + m.a * x! + m.e, y: r.top + m.d * y! + m.f };
    },
    [x, y],
  );
async function tap(page: Page, x: number, y: number) {
  const p = await at(page, x, y);
  await page.mouse.click(p.x, p.y);
}
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
/** Types a value into a size field's keypad, which takes keys once it has the focus. */
async function enter(page: Page, field: RegExp, value: string) {
  await button(page, field).click();
  const pad = page.getByRole('dialog');
  await expect.poll(() => pad.evaluate((e) => e.contains(document.activeElement))).toBe(true);
  await page.keyboard.type(value);
  await pad.getByRole('button', { name: 'Übernehmen' }).click();
  await expect(pad).toBeHidden();
}
const saved = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('kerf.sketch')!));

test('rounds one corner, then all outer ones', async ({ page }) => {
  await open(page, sketch(RECT));
  await tap(page, 160, 110);
  await button(page, 'Rund').click();
  await expect(page.locator('svg.canvas').getByText('R10', { exact: true })).toBeVisible();
  await button(page, 'Alle äußeren Ecken so').click();
  await expect(page.locator('svg.canvas').getByText('4× R10')).toBeVisible();
  await expect(button(page, 'Alle äußeren Ecken so')).toBeHidden();
  await button(page, 'Rückgängig').click();
  await expect(page.locator('svg.canvas').getByText('R10', { exact: true })).toBeVisible();
});

test('a half closes with its mirrored one', async ({ page }) => {
  await open(page, sketch([[80, 0], [0, 0], [0, 65], [80, 65]], { open: true, circles: [[25, 25, 14]] }));
  await expect(button(page, /^Aufs Blech.*2 Enden offen/)).toBeVisible();
  await button(page, /spiegeln ›/).click();
  await expect(page.getByText('Was du links änderst, ändert sich rechts mit.')).toBeVisible();
  await expect(page.locator('svg.canvas').getByText('gesamt 160')).toBeVisible();
  await button(page, 'In einzelne Elemente auflösen').click();
  await expect(page.locator('svg.canvas').getByText('gesamt 160')).toBeHidden();
  await expect.poll(async () => (await saved(page)).ents.filter((e: { kind: string }) => e.kind === 'circle').length).toBe(2);
});

test('an outline becomes a frame, not wider than there is room', async ({ page }) => {
  await open(page, sketch(RECT, { lengths: [0, 1] }));
  await tap(page, 80, 0);
  await button(page, /^Rundum größer oder kleiner/).click();
  await enter(page, /^Abstand/, '60');
  await expect(page.getByText(/Geht hier nur bis/)).toBeVisible();
  await expect(button(page, 'Übernehmen')).toBeDisabled();
  await enter(page, /^Abstand/, '8');
  await button(page, 'Übernehmen').click();
  await expect(button(page, 'Aufs Blech')).toBeEnabled();
  expect((await saved(page)).ents).toHaveLength(8);
});

test('a hole for a screw, all equal ones with it', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('kerf.plate', JSON.stringify({ parts: [], thickness: 6 })));
  await open(page, sketch(RECT, { lengths: [0, 1], circles: [[30, 40, 14], [130, 40, 14]] }));
  await tap(page, 37, 40);
  await button(page, /^Für Schraube/).click();
  await button(page, 'M12').click();
  await expect(page.getByText('M12 zum Durchstecken: 13,5 mm. Gilt für alle 2 gleich großen Löcher.')).toBeVisible();
  await button(page, 'Übernehmen').click();
  await expect(button(page, /^Durchmesser .*mm$/)).toContainText('13,5');
  await button(page, /^Für Schraube/).click();
  await button(page, 'Gewinde').click();
  await button(page, 'M4').click();
  await expect(page.getByText('Gewinde M4: Kernloch 3,3 mm.', { exact: false })).toBeVisible();
  // Smaller than the 6 mm sheet is thick: marked, not cut.
  await expect(button(page, 'Nur anzeichnen')).toHaveAttribute('aria-pressed', 'true');
  await button(page, 'Übernehmen').click();
  await expect.poll(async () => (await saved(page)).ents.filter((e: { mark?: boolean }) => e.mark).length).toBe(2);
});

test('trims the piece up to the next crossing', async ({ page }) => {
  await open(page, sketch([[0, 0], [140, 0], [140, 70], [0, 70]], { lengths: [0, 3], circles: [[70, 70, 68]] }));
  await button(page, 'Kürzen').click();
  // Slid off, nothing happens.
  const p = await at(page, 70, 36);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move(p.x, p.y + 60);
  await page.mouse.up();
  expect((await saved(page)).ents).toHaveLength(5);
  await tap(page, 70, 36);
  await tap(page, 70, 70);
  await expect.poll(async () => (await saved(page)).ents.map((e: { kind: string }) => e.kind).sort()).toEqual(['arc', 'line', 'line', 'line', 'line', 'line']);
});
