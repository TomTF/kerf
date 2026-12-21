import { describe, expect, it } from 'vitest';
import { hashText, sheetFingerprint, stableText, type SheetState } from './fingerprint';
import type { CamOptions, CutParams } from './types';

const DEFAULT_OPTIONS: CamOptions = {
  leadIn: 4,
  leadOut: 2,
  holeFactor: 2.5,
  holeFeedPct: 60,
  overburn: 1.5,
  probeOffset: 1.5,
  safeZ: 15,
  probeStart: 6,
  plungeFeed: 500,
  probeFeed: 1000,
  rapidClearance: 10,
  torchRadius: 18,
  slatSpacing: 60,
};

const cut: CutParams = {
  torch: 'Maschinenbrenner',
  cartridge: 'Standard',
  material: 'Baustahl',
  thickness: 3,
  current: 45,
  feed: 2500,
  volts: 127,
  kerf: 1.5,
  pierceHeight: 3.8,
  cutHeight: 1.5,
  pierceDelay: 0.5,
  checked: false,
};

/** A drawn shape: a square with one arc edge of bulge `b`. */
function custom(b: number, x2 = 100): SheetState['parts'][number]['template'] {
  return {
    kind: 'custom',
    shape: {
      outer: { verts: [{ x: 0, y: 0, b: 0 }, { x: x2, y: 0, b }, { x: x2, y: 100, b: 0 }, { x: 0, y: 100, b: 0 }] },
      holes: [],
    },
  };
}

function state(over: Partial<SheetState> = {}): SheetState {
  return {
    parts: [
      { name: 'Ring', template: { kind: 'ring', d: 120, dIn: 60 }, x: 10, y: 10, rot: 0 },
      { name: 'Knotenblech', template: { kind: 'gusset', a: 150, b: 150, c: 15 }, x: 150, y: 10, rot: 90 },
      { name: 'Form', template: custom(0), x: 400, y: 10, rot: 0 },
    ],
    torch: 'Maschinenbrenner',
    material: 'Baustahl',
    thickness: 3,
    options: { ...DEFAULT_OPTIONS },
    cut,
    ...over,
  };
}

describe('stableText', () => {
  it('counts float noise below a millionth as equal', () => {
    expect(stableText({ x: 0.1 + 0.2 })).toBe(stableText({ x: 0.3 }));
    expect(stableText({ x: 10.0000004 })).toBe(stableText({ x: 10 }));
    expect(stableText({ x: 10.00001 })).not.toBe(stableText({ x: 10 }));
    expect(stableText(-0)).toBe(stableText(0));
  });

  it('ignores the order of keys and leaves out undefined', () => {
    expect(stableText({ b: 1, a: [2, { d: 3, c: undefined }] })).toBe(stableText({ a: [2, { d: 3 }], b: 1 }));
    expect(stableText({ a: 1 })).not.toBe(stableText({ a: '1' }));
  });
});

describe('hashText', () => {
  it('is stable and tells texts apart', () => {
    expect(hashText('Kerf')).toBe(hashText('Kerf'));
    expect(hashText('Kerf')).not.toBe(hashText('kerf'));
    expect(hashText('')).toMatch(/^[0-9a-z]+$/);
  });
});

describe('sheetFingerprint', () => {
  const base = sheetFingerprint(state());

  it('tells the cartridges apart, and keeps the standard one as it was', () => {
    const fine = { ...cut, cartridge: 'FineCut' };
    expect(sheetFingerprint(state({ cartridge: 'FineCut', cut: fine }))).not.toBe(base);
    expect(sheetFingerprint(state({ cartridge: 'FineCut langsam', cut: { ...fine, cartridge: 'FineCut langsam' } }))).not.toBe(sheetFingerprint(state({ cartridge: 'FineCut', cut: fine })));
    expect(sheetFingerprint(state({ cartridge: undefined }))).toBe(base);
  });

  it('is the same for the same sheet, part ids and the sheet itself aside', () => {
    expect(sheetFingerprint(state())).toBe(base);
    const withIds = state();
    withIds.parts = withIds.parts.map((p, i) => ({ ...p, id: i + 7 }));
    expect(sheetFingerprint(withIds)).toBe(base);
    // Size, margin and gap of the sheet never reach the planner.
    expect(sheetFingerprint({ ...state(), sheet: { w: 800, h: 1200, margin: 40, gap: 30 } } as SheetState)).toBe(base);
  });

  it('changes with every input of the job', () => {
    const moved = state();
    moved.parts[0] = { ...moved.parts[0]!, x: 11 };
    const turned = state();
    turned.parts[1] = { ...turned.parts[1]!, rot: 180 };
    const resized = state();
    resized.parts[0] = { ...resized.parts[0]!, template: { kind: 'ring', d: 121, dIn: 60 } };
    const renamed = state();
    renamed.parts[0] = { ...renamed.parts[0]!, name: 'Ring klein' };
    const bulged = state();
    bulged.parts[2] = { ...bulged.parts[2]!, template: custom(0.2) };
    const vertexMoved = state();
    vertexMoved.parts[2] = { ...vertexMoved.parts[2]!, template: custom(0, 101) };
    const variants = [
      moved,
      turned,
      resized,
      renamed,
      bulged,
      vertexMoved,
      state({ parts: state().parts.slice(1) }),
      state({ parts: [...state().parts].reverse() }),
      state({ material: 'Edelstahl' }),
      state({ thickness: 4 }),
      state({ torch: 'Handbrenner' }),
      state({ options: { ...DEFAULT_OPTIONS, leadIn: 5 } }),
      state({ options: { ...DEFAULT_OPTIONS, overburn: 2 } }),
      state({ options: { ...DEFAULT_OPTIONS, holeFeedPct: 50 } }),
      state({ options: { ...DEFAULT_OPTIONS, probeOffset: 1.6 } }),
      state({ cut: { ...cut, feed: 2400 } }),
      state({ cut: { ...cut, kerf: 1.6 } }),
      state({ cut: null }),
    ];
    const keys = variants.map(sheetFingerprint);
    for (const k of keys) expect(k).not.toBe(base);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
