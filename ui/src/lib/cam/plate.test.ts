// The sheet store against a fake CAM core: parts too close, a damaged stored layout, and the
// cut data picked for a thickness.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CutParams, Placement, Shape, Template } from './types';

/** localStorage for the store, kept across module reloads like the real one. */
const stored = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => stored.get(k) ?? null,
  setItem: (k: string, v: string) => void stored.set(k, v),
  removeItem: (k: string) => void stored.delete(k),
});

const entry = (material: string, thickness: number): CutParams => ({
  torch: 'Maschinenbrenner',
  cartridge: 'Standard',
  material,
  thickness,
  current: 45,
  feed: 2500,
  pierceHeight: 3.8,
  pierceDelay: 0.5,
  cutHeight: 1.5,
  kerf: 1.5,
  volts: 120,
  checked: false,
});

const fake = vi.hoisted(() => ({ table: [] as CutParams[], warn: false, loadFails: false, nestUsed: null as unknown, hole: false, options: null as unknown }));

/** The chart of the plasma source. */
vi.mock('../profile/sources', async (original) => {
  const real = await original<typeof import('../profile/sources')>();
  return { ...real, sourceOf: (id: string | null) => ({ ...real.sourceOf(id)!, rows: fake.table }) };
});

vi.mock('./wasm', () => {
  class CamError extends Error {}
  /** A rectangle w × h from (0, 0); a negative size cannot be made. */
  const shape = (t: Template): Shape => {
    if (t.kind !== 'rect' || t.w <= 0 || t.h <= 0) throw new CamError('Maße ungültig');
    return {
      outer: {
        verts: [
          { x: 0, y: 0, b: 0 },
          { x: t.w, y: 0, b: 0 },
          { x: t.w, y: t.h, b: 0 },
          { x: 0, y: t.h, b: 0 },
        ],
      },
      // With `fake.hole`: a 10 mm square hole 6 mm from the left edge.
      holes: fake.hole
        ? [
            {
              verts: [
                { x: 6, y: t.h / 2 - 5, b: 0 },
                { x: 16, y: t.h / 2 - 5, b: 0 },
                { x: 16, y: t.h / 2 + 5, b: 0 },
                { x: 6, y: t.h / 2 + 5, b: 0 },
              ],
            },
          ]
        : [],
    };
  };
  const cam = {
    shape,
    placed: (p: Placement): Shape => ({ outer: { verts: p.shape.outer.verts.map((v) => ({ ...v, x: v.x + p.x, y: v.y + p.y })) }, holes: [] }),
    /** With `fake.warn`, one planner warning in the language of the options, as the core words it. */
    plan: (job: { parts: unknown[]; options?: { lang?: string } }) => ({
      ...((fake.options = job.options), {}),
      gcode: '',
      warnings: fake.warn ? [job.options?.lang === 'en' ? `${job.parts.length}: hole left out` : `${job.parts.length}: Loch weggelassen`] : [],
      toolpaths: [],
    }),
    nest: (_s: unknown, _sheet: unknown, _rotate: boolean, used: unknown) => {
      fake.nestUsed = used;
      return { placements: [], left: [] };
    },
  };
  const loadCam = async () => {
    if (fake.loadFails) throw new Error('wasm fehlt');
  };
  return { cam, CamError, loadCam };
});

async function fresh() {
  vi.resetModules();
  const { plate } = await import('./plate.svelte');
  return plate;
}

/** The store with the cut table loaded. */
async function loaded() {
  const plate = await fresh();
  await plate.load();
  return plate;
}

const square = (w = 50): Template => ({ kind: 'rect', w, h: w, r: 0 });

beforeEach(() => {
  stored.clear();
  fake.warn = false;
  fake.loadFails = false;
  fake.hole = false;
  fake.table = [entry('Baustahl', 2), entry('Baustahl', 3), entry('Baustahl', 5), entry('Edelstahl', 2)];
});

describe('parts too close', () => {
  /** Two 50 mm squares, the second at `x`, both at y 20. */
  async function two(x: number) {
    const plate = await loaded();
    plate.add(square(), 'A', 1);
    plate.add(square(), 'B', 1);
    const [a, b] = plate.parts;
    plate.move(a!.id, 10, 20);
    plate.move(b!.id, x, 20);
    return { plate, a: a!.id, b: b!.id };
  }

  it('needs lead-in, kerf and pierce crater between parts: 7 mm here', async () => {
    const plate = await loaded();
    // Lead-in 4 + kerf 1,5 + crater 1,5.
    expect(plate.clearance).toBe(7);
  });

  it('marks both parts closer than that and holds back the job', async () => {
    const { plate, a, b } = await two(62);
    expect([...plate.clashes].sort()).toEqual([a, b].sort());
    expect(plate.blocker).toBe('Teile zu nah beieinander (mindestens 7 mm). Anordnen?');
    expect(plate.arrangeHelps).toBe(true);
    expect(plate.planned).toBeNull();
  });

  it('takes exactly the clearance', async () => {
    const { plate } = await two(67);
    expect(plate.clashes.size).toBe(0);
    expect(plate.blocker).toBeNull();
  });

  it('marks a part closer to the sheet edge than the margin', async () => {
    const { plate, a } = await two(200);
    plate.move(a, 5, 20);
    expect([...plate.clashes]).toEqual([a]);
    // The margin is at least the clearance, even when set smaller.
    plate.setSheet({ margin: 2 });
    expect([...plate.clashes]).toEqual([a]);
    plate.move(a, 7, 20);
    expect(plate.clashes.size).toBe(0);
    // And at the far edge.
    plate.move(a, 1500 - 7 - 49, 20);
    expect([...plate.clashes]).toEqual([a]);
    expect(plate.blocker).toBe('Teile zu nah am Rand (mindestens 7 mm). Anordnen?');
  });

  it('says so when a part reaches beyond the sheet', async () => {
    const { plate, a } = await two(200);
    plate.move(a, 1480, 20);
    expect(plate.blocker).toBe('Teile ragen über das Blech. Anordnen?');
    expect(plate.arrangeHelps).toBe(true);
    plate.move(a, 10, 20);
    expect(plate.arrangeHelps).toBe(false);
  });

  it('grows with a wider lead-in', async () => {
    const { plate, a, b } = await two(67);
    plate.setOptions({ leadIn: 6 });
    expect(plate.clearance).toBe(9);
    expect([...plate.clashes].sort()).toEqual([a, b].sort());
    expect(plate.blocker).toContain('mindestens 9 mm');
  });
});

describe('a free sheet shape', () => {
  /** A right triangle 600 × 600, the slanted edge from (600, 0) to (0, 600). */
  const triangle: [number, number][] = [
    [0, 0],
    [600, 0],
    [0, 600],
  ];

  it('takes the shape with its box as the sheet size, and back to a rectangle', async () => {
    const plate = await loaded();
    plate.setShape(triangle);
    expect(plate.sheet).toEqual({ w: 600, h: 600, margin: 10, gap: 10, outline: triangle });
    plate.setShape(null, { w: 1500, h: 1000 });
    expect(plate.sheet).toEqual({ w: 1500, h: 1000, margin: 10, gap: 10 });
  });

  it('checks the parts against the slanted edge, not the box', async () => {
    const plate = await loaded();
    plate.setShape(triangle);
    plate.add(square(), 'A', 1);
    const a = plate.parts[0]!.id;
    plate.move(a, 20, 20);
    expect(plate.clashes.size).toBe(0);
    // Inside the box, beyond the slanted edge.
    plate.move(a, 400, 400);
    expect(plate.layoutFaults.beyond.has(a)).toBe(true);
    // Inside the shape, but closer to the slanted edge than the margin.
    plate.move(a, 245, 245);
    expect(plate.layoutFaults.beyond.has(a)).toBe(false);
    expect(plate.layoutFaults.edge.has(a)).toBe(true);
  });

  it('places new parts inside the shape', async () => {
    const plate = await loaded();
    plate.setShape(triangle);
    expect(plate.add(square(100), 'A', 3)).toBe(0);
    expect(plate.clashes.size).toBe(0);
    // Its box would hold a 400 mm square, the triangle does not.
    expect(plate.add(square(400), 'B', 1)).toBe(1);
  });

  it('is remembered, and a damaged shape is left out', async () => {
    const plate = await loaded();
    plate.setShape(triangle);
    expect((await fresh()).sheet.outline).toEqual(triangle);
    stored.set('kerf.plate', JSON.stringify({ sheet: { w: 600, h: 600, margin: 10, gap: 10, outline: [[0, 0], [1, 'x'], [0, 600]] } }));
    expect((await fresh()).sheet).toEqual({ w: 600, h: 600, margin: 10, gap: 10 });
  });
});

describe('the rest sheet (S1)', () => {
  /** Two 50 mm squares at (20, 20) and (100, 20), the sheet's parts cut as they stand. */
  async function cut() {
    const plate = await loaded();
    plate.add(square(), 'A', 2);
    const [a, b] = plate.parts;
    plate.move(a!.id, 20, 20);
    plate.move(b!.id, 100, 20);
    const boxes = [...plate.boxes.values()];
    // A hole inside the first part belongs to it.
    const hole = { minX: 30, minY: 30, maxX: 40, maxY: 40 };
    const r = plate.markCut([...boxes, hole], 1000, true);
    return { plate, r };
  }

  it('locks each cut part as its box plus the safety distance, and takes the parts off the list', async () => {
    const { plate, r } = await cut();
    expect(r.areas).toBe(2);
    expect(r.removed.map((x) => x.part.name)).toEqual(['A', 'A']);
    expect(plate.parts).toEqual([]);
    const g = plate.room.gap;
    expect(plate.used.map(({ minX, minY, maxX, maxY, at }) => ({ minX, minY, maxX, maxY, at }))).toEqual([
      { minX: 20 - g, minY: 20 - g, maxX: 70 + g, maxY: 70 + g, at: 1000 },
      { minX: 100 - g, minY: 20 - g, maxX: 150 + g, maxY: 70 + g, at: 1000 },
    ]);
    // Not past the sheet's edge; an area outside it is none.
    plate.markCut([{ minX: -5, minY: 980, maxX: 40, maxY: 1600 }, { minX: 2000, minY: 0, maxX: 2100, maxY: 50 }], 2000, false);
    expect(plate.used.at(-1)).toMatchObject({ minX: 0, maxX: 40 + g, maxY: plate.sheet.h });
    expect(plate.used.length).toBe(3);
    // The outline of the part cut there, for the picture.
    expect(plate.used[0]!.d).toMatch(/^M20 20/);
  });

  it('a job from elsewhere locks its areas, the parts on the list stay', async () => {
    const plate = await loaded();
    plate.add(square(), 'A', 1);
    const r = plate.markCut([{ minX: 300, minY: 300, maxX: 400, maxY: 400 }], 5, false);
    expect(r).toEqual({ areas: 1, removed: [] });
    expect(plate.parts.length).toBe(1);
    expect(plate.used[0]!.d).toBeUndefined();
  });

  it('a job from elsewhere takes off only the parts lying where it cut', async () => {
    const plate = await loaded();
    plate.add(square(), 'A', 2);
    const [a, b] = plate.parts;
    plate.move(a!.id, 320, 320);
    plate.move(b!.id, 600, 20);
    const r = plate.markCut([{ minX: 300, minY: 300, maxX: 400, maxY: 400 }], 5, false);
    expect(r.removed.map((x) => x.part.id)).toEqual([a!.id]);
    expect(plate.parts.map((p) => p.id)).toEqual([b!.id]);
  });

  it('"Dieselben noch einmal" puts the parts cut last back, arranged around the areas, once', async () => {
    const { plate } = await cut();
    expect(plate.again.length).toBe(2);
    expect(plate.placeAgain()).toBe(0);
    expect(plate.parts.map((p) => p.name)).toEqual(['A', 'A']);
    expect(fake.nestUsed).toEqual(plate.used);
    expect(plate.again).toEqual([]);
    expect(plate.placeAgain()).toBe(0);
    expect(plate.parts.length).toBe(2);
  });

  it('new parts keep out of the locked areas; one moved onto them holds the job back', async () => {
    const { plate } = await cut();
    plate.add(square(), 'C', 1);
    const c = plate.parts[0]!;
    const box = plate.boxes.get(c.id)!;
    expect(plate.used.some((u) => box.minX < u.maxX && u.minX < box.maxX && box.minY < u.maxY && u.minY < box.maxY)).toBe(false);
    expect(plate.clashes.size).toBe(0);
    plate.move(c.id, 30, 30);
    expect(plate.layoutFaults.used.has(c.id)).toBe(true);
    expect(plate.blocker).toBe('Teile liegen auf einer geschnittenen Fläche. Anordnen?');
    expect(plate.arrangeHelps).toBe(true);
  });

  it('"Anordnen" goes around the locked areas', async () => {
    const { plate } = await cut();
    plate.add(square(), 'C', 1);
    plate.arrange();
    expect(fake.nestUsed).toEqual(plate.used);
  });

  it('a tap frees an area, with undo; all at once too', async () => {
    const { plate } = await cut();
    const a = plate.freeUsed(0)!;
    expect(plate.used.length).toBe(1);
    plate.restoreUsed([a]);
    plate.restoreUsed([a]);
    expect(plate.used.length).toBe(2);
    const all = plate.freeAllUsed();
    expect(all.length).toBe(2);
    expect(plate.used).toEqual([]);
    plate.restoreUsed(all);
    expect(plate.used.length).toBe(2);
  });

  it('is remembered with the sheet, a damaged area is left out', async () => {
    const { plate } = await cut();
    expect((await fresh()).used).toEqual(JSON.parse(JSON.stringify(plate.used)));
    const raw = JSON.parse(stored.get('kerf.plate')!) as { used: unknown[] };
    raw.used.push({ minX: 0, minY: 0, maxX: 'x', maxY: 1, at: 1 }, { minX: 5, minY: 5, maxX: 1, maxY: 9, at: 1 });
    stored.set('kerf.plate', JSON.stringify(raw));
    expect((await fresh()).used.length).toBe(2);
  });
});

describe('the stored layout', () => {
  it('turns a sheet saved before X became the long axis, which only fits turned', async () => {
    stored.set('kerf.plate', JSON.stringify({ parts: [], sheet: { w: 1000, h: 1500, margin: 10, gap: 10 } }));
    expect((await fresh()).sheet).toEqual({ w: 1500, h: 1000, margin: 10, gap: 10 });
    // One that fits as it lies stays.
    stored.set('kerf.plate', JSON.stringify({ parts: [], sheet: { w: 600, h: 900, margin: 10, gap: 10 } }));
    expect((await fresh()).sheet).toEqual({ w: 600, h: 900, margin: 10, gap: 10 });
  });

  it('keeps the parts that are complete and drops the rest', async () => {
    stored.set(
      'kerf.plate',
      JSON.stringify({
        parts: [{ template: square(10), x: 1, y: 2 }, { x: 'a' }, null, { template: 'rect', x: 1, y: 1 }, { template: square(20), x: 30, y: 40, rot: 90, name: 'B' }],
        sheet: { w: NaN, h: 1200 },
        thickness: 'dick',
        options: { leadIn: 'x' },
      }),
    );
    const plate = await fresh();
    expect(plate.parts.map((p) => ({ id: p.id, x: p.x, y: p.y, rot: p.rot, name: p.name }))).toEqual([
      { id: 1, x: 1, y: 2, rot: 0, name: '' },
      { id: 2, x: 30, y: 40, rot: 90, name: 'B' },
    ]);
    // A sheet or options with one bad value fall back as a whole.
    expect(plate.sheet).toEqual({ w: 1500, h: 1000, margin: 10, gap: 10 });
    expect(plate.options.leadIn).toBe(4);
    expect(plate.thickness).toBe(3);
    // New parts get fresh ids.
    await plate.load();
    plate.add(square(), 'C', 1);
    expect(plate.parts.at(-1)!.id).toBe(3);
  });

  it('starts empty from unreadable data, and keeps a good layout as it was', async () => {
    stored.set('kerf.plate', '{kaputt');
    expect((await fresh()).parts).toEqual([]);
    stored.set('kerf.plate', JSON.stringify({ parts: 'x' }));
    expect((await fresh()).parts).toEqual([]);

    const plate = await loaded();
    plate.add(square(), 'A', 2);
    plate.setSheet({ w: 1200 });
    const again = await fresh();
    expect(again.parts.map((p) => p.name)).toEqual(['A', 'A']);
    expect(again.sheet.w).toBe(1200);
  });

  it('starts empty from a stored null, list or number, and skips a part whose template is null', async () => {
    for (const raw of ['null', '[1, 2]', '5', '"Tafel"']) {
      stored.set('kerf.plate', raw);
      stored.set('kerf.cuts', raw);
      const plate = await fresh();
      expect(plate.parts).toEqual([]);
      expect(plate.overrides).toEqual({});
      expect(plate.sheet).toEqual({ w: 1500, h: 1000, margin: 10, gap: 10 });
    }
    stored.set('kerf.plate', JSON.stringify({ parts: [{ template: null, x: 1, y: 2 }, { template: square(10), x: 5, y: 5 }] }));
    expect((await fresh()).parts.map((p) => p.x)).toEqual([5]);
  });

  it('a part that no longer makes a shape is named, not dropped', async () => {
    stored.set('kerf.plate', JSON.stringify({ parts: [{ template: square(10), x: 20, y: 20 }, { template: square(-1), x: 100, y: 20 }] }));
    const plate = await loaded();
    expect(plate.parts).toHaveLength(2);
    expect([...plate.broken]).toEqual([2]);
    expect(plate.blocker).toBe('Ein Teil lässt sich nicht mehr berechnen, bitte entfernen');
  });
});

describe('the FineCut cartridge', () => {
  const fine = (material: string, thickness: number, cartridge = 'FineCut'): CutParams => ({ ...entry(material, thickness), cartridge, current: 40 });
  beforeEach(() => {
    fake.table = [entry('Baustahl', 1), entry('Baustahl', 3), entry('Baustahl', 6), entry('Aluminium', 3), fine('Baustahl', 1), fine('Baustahl', 3), fine('Baustahl', 1, 'FineCut langsam')];
  });

  it('chooses the rows of the cartridge and offers only those that exist for the material and thickness', async () => {
    const plate = await loaded();
    plate.setCut('Maschinenbrenner', 'Baustahl', 3, 'FineCut');
    expect(plate.cartridge).toBe('FineCut');
    expect(plate.cut?.current).toBe(40);
    expect(plate.thicknesses).toEqual([1, 3]);
    plate.setCut('Maschinenbrenner', 'Baustahl', 1);
    expect(plate.cartridges).toEqual(['Standard', 'FineCut', 'FineCut langsam']);
    plate.setCut('Maschinenbrenner', 'Baustahl', 3);
    expect(plate.cartridges).toEqual(['Standard', 'FineCut']);
  });

  it('locks FineCut for aluminium and above 4 mm, and falls back to the standard cartridge', async () => {
    const plate = await loaded();
    plate.setCut('Maschinenbrenner', 'Aluminium', 3);
    expect(plate.cartridges).toEqual(['Standard']);
    plate.setCut('Maschinenbrenner', 'Baustahl', 6);
    expect(plate.cartridges).toEqual(['Standard']);
    plate.setCut('Maschinenbrenner', 'Baustahl', 3, 'FineCut');
    plate.setCut('Maschinenbrenner', 'Aluminium', 3);
    expect(plate.cartridge).toBe('Standard');
  });

  it('keeps the own values per cartridge and takes old stored data as standard', async () => {
    stored.set('kerf.plate', JSON.stringify({ torch: 'Maschinenbrenner', material: 'Baustahl', thickness: 3 }));
    const plate = await loaded();
    expect(plate.cartridge).toBe('Standard');
    plate.setCutValue('feed', 1234);
    plate.setCut('Maschinenbrenner', 'Baustahl', 3, 'FineCut');
    expect(plate.cut?.feed).toBe(2500);
    plate.save();
    expect(JSON.parse(stored.get('kerf.plate')!).cartridge).toBe('FineCut');
    plate.setCut('Maschinenbrenner', 'Baustahl', 3, 'Standard');
    expect(plate.cut?.feed).toBe(1234);
  });
});

describe('cut data for a thickness', () => {
  it('keeps a thickness the table has', async () => {
    const plate = await loaded();
    plate.setCut('Maschinenbrenner', 'Baustahl', 5);
    expect(plate.thickness).toBe(5);
    expect(plate.cut?.thickness).toBe(5);
  });

  it('takes the nearest one, the thicker of two as near (it surely cuts through)', async () => {
    const plate = await loaded();
    plate.setCut('Maschinenbrenner', 'Baustahl', 6);
    expect(plate.thickness).toBe(5);
    plate.setCut('Maschinenbrenner', 'Baustahl', 2.4);
    expect(plate.thickness).toBe(2);
    plate.setCut('Maschinenbrenner', 'Baustahl', 4);
    expect(plate.thickness).toBe(5);
    plate.setCut('Maschinenbrenner', 'Baustahl', 2.5);
    expect(plate.thickness).toBe(3);
    expect(plate.thicknesses).toEqual([2, 3, 5]);
  });

  it('falls back to the first material for one the table does not have', async () => {
    const plate = await loaded();
    plate.setCut('Maschinenbrenner', 'Kupfer', 3);
    expect(plate.material).toBe('Baustahl');
    expect(plate.thickness).toBe(3);
    // A material with one thickness only.
    plate.setCut('Maschinenbrenner', 'Edelstahl', 3);
    expect(plate.thickness).toBe(2);
  });

  it('takes a feed into an entry other than the chosen one, with undo', async () => {
    const plate = await loaded();
    plate.setCut('Maschinenbrenner', 'Baustahl', 2);
    const before = plate.setCutValueOf(entry('Baustahl', 3), 'feed', 2250);
    // The chosen entry stays as it was; the other one has the new feed, kept for the next start.
    expect(plate.cut?.feed).toBe(2500);
    expect(plate.overrides['Maschinenbrenner|Baustahl|3']?.values.feed).toBe(2250);
    expect(JSON.parse(stored.get('kerf.cuts') ?? '{}')['Maschinenbrenner|Baustahl|3'].values.feed).toBe(2250);
    plate.restoreCut(before);
    expect(plate.overrides['Maschinenbrenner|Baustahl|3']).toBeUndefined();
  });

  it('a stored thickness the table no longer has is moved to the nearest on load', async () => {
    stored.set('kerf.plate', JSON.stringify({ material: 'Baustahl', thickness: 4.5 }));
    const plate = await loaded();
    expect(plate.thickness).toBe(5);
    expect(plate.cut).not.toBeNull();
  });
});

describe('remove and restore', () => {
  async function abc() {
    const plate = await loaded();
    for (const name of ['A', 'B', 'C']) plate.add(square(20), name, 1);
    return plate;
  }
  const names = (plate: { parts: { name: string }[] }) => plate.parts.map((p) => p.name);

  it('puts a removed part back in its place', async () => {
    const plate = await abc();
    const r = plate.remove(plate.parts[1]!.id)!;
    expect(names(plate)).toEqual(['A', 'C']);
    plate.restore(r);
    expect(names(plate)).toEqual(['A', 'B', 'C']);
    expect(plate.selected).toBe(r.part.id);
    expect(plate.remove(999)).toBeNull();
  });

  it('puts cleared parts back in their order, given in any order, each once', async () => {
    const plate = await abc();
    const all = plate.clear();
    expect(names(plate)).toEqual([]);
    plate.restore([all[2]!, all[0]!]);
    expect(names(plate)).toEqual(['A', 'C']);
    plate.restore(all);
    expect(names(plate)).toEqual(['A', 'B', 'C']);
    plate.restore(all);
    expect(names(plate)).toEqual(['A', 'B', 'C']);
  });

  it('puts parts taken off one by one back in their order, in any order', async () => {
    for (const reverse of [false, true]) {
      stored.clear();
      const plate = await abc();
      plate.add(square(20), 'D', 1);
      const b = plate.remove(plate.parts[1]!.id)!; // B
      const c = plate.remove(plate.parts[1]!.id)!; // C, now at the same index
      expect(names(plate)).toEqual(['A', 'D']);
      plate.restore(reverse ? [c, b] : [b, c]);
      expect(names(plate)).toEqual(['A', 'B', 'C', 'D']);
    }
  });

  it('"Anordnen" can be taken back', async () => {
    const plate = await abc();
    plate.move(plate.parts[0]!.id, 300, 400);
    const before = plate.spots();
    plate.placeAt(before.map((s) => ({ ...s, x: s.x + 1 })));
    plate.remove(plate.parts[2]!.id);
    plate.placeAt(before);
    expect(plate.spots()).toEqual(before.slice(0, 2));
  });
});

describe('in English', () => {
  it('says why the job is held back, with the clearance in English numbers', async () => {
    const plate = await loaded();
    const { locale } = await import('../i18n/i18n.svelte'); // the store's own copy (fresh modules)
    expect(plate.blocker).toBe('Noch keine Teile auf dem Blech');
    locale.lang = 'en';
    expect(plate.blocker).toBe('No parts on the sheet yet');
    plate.add(square(), 'A', 1);
    plate.add(square(), 'B', 1);
    plate.setOptions({ leadIn: 4.5 });
    const [a, b] = plate.parts;
    plate.move(a!.id, 10, 20);
    plate.move(b!.id, 65, 20);
    expect(plate.blocker).toBe('Parts too close together (at least 7.5 mm). Arrange?');
    locale.lang = 'de';
    expect(plate.blocker).toBe('Teile zu nah beieinander (mindestens 7,5 mm). Anordnen?');
  });

  it('keeps the reason a load failed, and words it in the language shown', async () => {
    fake.loadFails = true;
    const plate = await loaded();
    const { locale } = await import('../i18n/i18n.svelte');
    expect(plate.blocker).toBe('CAM-Kern nicht geladen: wasm fehlt');
    locale.lang = 'en';
    expect(plate.loadError).toBe('CAM core not loaded: wasm fehlt');
    expect(plate.blocker).toBe(plate.loadError);
    locale.lang = 'de';
  });
});

describe('planner warnings', () => {
  it('stay seen across a language switch, and come back when they change', async () => {
    fake.warn = true;
    const plate = await loaded();
    const { locale } = await import('../i18n/i18n.svelte'); // the store's own copy (fresh modules)
    locale.lang = 'de';
    plate.add(square(), 'A', 1);
    expect(plate.warnText).toBe('1: Loch weggelassen');
    expect(plate.needsAck).toBe(true);
    plate.ackWarnings();
    expect(plate.needsAck).toBe(false);
    locale.lang = 'en';
    expect(plate.warnText).toBe('1: hole left out');
    expect(plate.needsAck).toBe(false);
    plate.add(square(), 'B', 1);
    expect(plate.needsAck).toBe(true);
    // Seen in English counts in German too.
    plate.ackWarnings();
    locale.lang = 'de';
    expect(plate.warnText).toBe('2: Loch weggelassen');
    expect(plate.needsAck).toBe(false);
  });
});

describe('a web too thin for the sheet', () => {
  it('holds the job back on a sheet thicker than the web, not on a thin one', async () => {
    fake.hole = true;
    fake.table = [entry('Baustahl', 3), entry('Baustahl', 10)];
    const plate = await loaded();
    plate.setCut('Maschinenbrenner', 'Baustahl', 3);
    plate.add(square(), 'Lasche', 1);
    plate.move(plate.parts[0]!.id, 20, 20);
    expect(plate.thinWebs).toEqual([]);
    expect(plate.blocker).toBeNull();
    plate.setCut('Maschinenbrenner', 'Baustahl', 10);
    expect(plate.thinWebs).toEqual([{ name: 'Lasche', w: 6, ids: [plate.parts[0]!.id] }]);
    expect(plate.blocker).toBe('Lasche: Steg 6 mm ist bei 10 mm Blech zu schmal');
    expect(plate.planned).toBeNull();
  });
});

describe('a hole pattern as the job of Schneiden', () => {
  const pattern = {
    name: 'Lochbild',
    shape: { outer: { verts: [{ x: 0, y: 0, b: 0 }, { x: 100, y: 0, b: 0 }, { x: 100, y: 50, b: 0 }, { x: 0, y: 50, b: 0 }] }, holes: [] },
    help: [],
    how: 'corner' as const,
  };

  it('gives way to parts put on the sheet, once offered back', async () => {
    const plate = await loaded();
    plate.setHoles(pattern);
    plate.add(square(), 'A', 1);
    // Schneiden and the machine job show the sheet again.
    expect(plate.holes).toBeNull();
    expect(plate.takeReplaced()).toEqual(pattern);
    expect(plate.takeReplaced()).toBeNull();
    plate.setHoles(pattern);
    plate.addGroup([{ template: square(), name: 'B', x: 0, y: 0 }], 1);
    expect(plate.holes).toBeNull();
    expect(plate.takeReplaced()).toEqual(pattern);
  });

  it('replaces nothing without a hole pattern', async () => {
    const plate = await loaded();
    plate.add(square(), 'A', 1);
    expect(plate.takeReplaced()).toBeNull();
  });
});

describe('a sheet too thick to pierce (edge start)', () => {
  const thick = (): CutParams => ({ ...entry('Baustahl', 20), feed: 170, pierceHeight: 3.2, pierceDelay: 1.5, cutHeight: 3.2, edgeStart: true });
  type EdgeOptions = { sheet?: [number, number][]; edgeHoles?: string; avoid?: number[][] };

  it('plans the job with the sheet edge instead of holding it back', async () => {
    fake.table = [entry('Baustahl', 3), thick()];
    const plate = await loaded();
    plate.add(square(), 'A', 1);
    plate.setCut('Maschinenbrenner', 'Baustahl', 20);
    expect(plate.blocker).toBeNull();
    expect(plate.planned).not.toBeNull();
    const o = fake.options as EdgeOptions;
    expect(o.sheet).toEqual([[0, 0], [1500, 0], [1500, 1000], [0, 1000]]);
    expect(o.edgeHoles).toBe('drill');
    expect(o.avoid).toEqual([]);
  });

  it('remembers "outline only" and leaves the thin-web check out then', async () => {
    fake.table = [entry('Baustahl', 3), thick()];
    fake.hole = true;
    let plate = await loaded();
    plate.add(square(), 'A', 1);
    plate.setCut('Maschinenbrenner', 'Baustahl', 20);
    // The hole sits 6 mm from the edge: too thin a web for 20 mm, while the hole is cut.
    expect(plate.thinWebs.length).toBe(1);
    plate.setEdgeHoles('skip');
    expect(plate.thinWebs).toEqual([]);
    expect(plate.blocker).toBeNull();
    // The plan is made when asked for.
    expect(plate.planned).not.toBeNull();
    expect((fake.options as EdgeOptions).edgeHoles).toBe('skip');
    plate = await loaded();
    expect(plate.edgeHoles).toBe('skip');
  });

  it('gives the planner no sheet edge for a sheet that can be pierced', async () => {
    fake.options = null;
    const plate = await loaded();
    plate.add(square(), 'A', 1);
    plate.setCut('Maschinenbrenner', 'Baustahl', 3);
    expect(plate.planned).not.toBeNull();
    expect((fake.options as EdgeOptions).sheet).toBeUndefined();
  });
});
