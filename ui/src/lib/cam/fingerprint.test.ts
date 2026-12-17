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
  plungeFeed: 500,
  probeFeed: 1000,
};

const cut: CutParams = {
  torch: 'Maschinenbrenner',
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

function state(over: Partial<SheetState> = {}): SheetState {
  return {
    parts: [
      { name: 'Ring', template: { kind: 'ring', d: 120, dIn: 60 }, x: 10, y: 10, rot: 0 },
      { name: 'Knotenblech', template: { kind: 'gusset', a: 150, b: 150, c: 15 }, x: 150, y: 10, rot: 90 },
    ],
    sheet: { w: 1000, h: 1500 },
    torch: 'Maschinenbrenner',
    material: 'Baustahl',
    thickness: 3,
    options: { ...DEFAULT_OPTIONS },
    cut,
    ...over,
  };
}

describe('stableText', () => {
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

  it('is the same for the same sheet, ids and margins aside', () => {
    expect(sheetFingerprint(state())).toBe(base);
    const withIds = state();
    withIds.parts = withIds.parts.map((p, i) => ({ ...p, id: i + 7 }));
    expect(sheetFingerprint(withIds)).toBe(base);
    expect(sheetFingerprint({ ...state(), sheet: { w: 1000, h: 1500, margin: 40, gap: 30 } as SheetState['sheet'] })).toBe(base);
  });

  it('changes with every input of the job', () => {
    const moved = state();
    moved.parts[0] = { ...moved.parts[0]!, x: 11 };
    const turned = state();
    turned.parts[1] = { ...turned.parts[1]!, rot: 180 };
    const resized = state();
    resized.parts[0] = { ...resized.parts[0]!, template: { kind: 'ring', d: 121, dIn: 60 } };
    const variants = [
      moved,
      turned,
      resized,
      state({ parts: state().parts.slice(1) }),
      state({ parts: [...state().parts].reverse() }),
      state({ material: 'Edelstahl' }),
      state({ thickness: 4 }),
      state({ torch: 'Handbrenner' }),
      state({ options: { ...DEFAULT_OPTIONS, leadIn: 5 } }),
      state({ cut: { ...cut, feed: 2400 } }),
      state({ sheet: { w: 1000, h: 1200 } }),
    ];
    const keys = variants.map(sheetFingerprint);
    for (const k of keys) expect(k).not.toBe(base);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
