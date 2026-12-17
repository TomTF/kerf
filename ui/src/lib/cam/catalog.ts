/** The part templates as the operator sees them: German names, fields, start values. */
import { contourBox } from './layout';
import type { Template, TemplateKind } from './types';

export interface Field {
  key: string;
  label: string;
  /** Whole numbers only (counts). */
  int?: boolean;
  min: number;
  max: number;
}

export interface TemplateInfo {
  kind: TemplateKind;
  name: string;
  fields: Field[];
  start: Template;
}

const mm = (key: string, label: string, min = 0.5, max = 1500): Field => ({ key, label, min, max });
const count = (key: string, label: string, max: number): Field => ({ key, label, int: true, min: 1, max });

export const TEMPLATES: TemplateInfo[] = [
  {
    kind: 'rect',
    name: 'Rechteck',
    fields: [mm('w', 'Breite'), mm('h', 'Höhe'), mm('r', 'Eckenradius', 0)],
    start: { kind: 'rect', w: 200, h: 100, r: 0 },
  },
  {
    kind: 'holePlate',
    name: 'Lochplatte',
    fields: [
      mm('w', 'Breite'),
      mm('h', 'Höhe'),
      mm('r', 'Eckenradius', 0),
      mm('holeD', 'Lochdurchmesser'),
      mm('inset', 'Randabstand Lochmitte'),
      count('nx', 'Löcher in X', 50),
      count('ny', 'Löcher in Y', 50),
    ],
    start: { kind: 'holePlate', w: 150, h: 150, r: 10, holeD: 14, inset: 20, nx: 2, ny: 2 },
  },
  {
    kind: 'circle',
    name: 'Ronde',
    fields: [mm('d', 'Durchmesser')],
    start: { kind: 'circle', d: 100 },
  },
  {
    kind: 'ring',
    name: 'Ring',
    fields: [mm('d', 'Außendurchmesser'), mm('dIn', 'Innendurchmesser')],
    start: { kind: 'ring', d: 120, dIn: 60 },
  },
  {
    kind: 'flange',
    name: 'Flansch',
    fields: [
      mm('d', 'Außendurchmesser'),
      mm('dIn', 'Bohrung (0 = keine)', 0),
      mm('pcd', 'Lochkreis'),
      mm('holeD', 'Lochdurchmesser'),
      count('n', 'Anzahl Löcher', 64),
    ],
    start: { kind: 'flange', d: 200, dIn: 60, n: 6, pcd: 150, holeD: 14 },
  },
  {
    kind: 'slot',
    name: 'Langloch',
    fields: [mm('l', 'Länge'), mm('w', 'Breite')],
    start: { kind: 'slot', l: 120, w: 40 },
  },
  {
    kind: 'gusset',
    name: 'Knotenblech',
    fields: [mm('a', 'Schenkel waagrecht'), mm('b', 'Schenkel senkrecht'), mm('c', 'Eckausschnitt', 0)],
    start: { kind: 'gusset', a: 150, b: 150, c: 15 },
  },
  {
    kind: 'angle',
    name: 'Winkel',
    fields: [mm('a', 'Schenkel waagrecht'), mm('b', 'Schenkel senkrecht'), mm('t', 'Breite')],
    start: { kind: 'angle', a: 150, b: 100, t: 40 },
  },
];

export function templateInfo(kind: TemplateKind): TemplateInfo {
  return TEMPLATES.find((t) => t.kind === kind)!;
}

/** Short size text for lists, e.g. "200 × 100" or "⌀ 120". */
export function templateSize(t: Template): string {
  const n = (v: number) => String(Math.round(v * 10) / 10).replace('.', ',');
  switch (t.kind) {
    case 'circle':
      return `⌀ ${n(t.d)}`;
    case 'ring':
      return `⌀ ${n(t.d)} / ${n(t.dIn)}`;
    case 'flange':
      return `⌀ ${n(t.d)}, ${t.n} × ⌀ ${n(t.holeD)}`;
    case 'slot':
      return `${n(t.l)} × ${n(t.w)}`;
    case 'rect':
    case 'holePlate':
      return `${n(t.w)} × ${n(t.h)}`;
    case 'gusset':
    case 'angle':
      return `${n(t.a)} × ${n(t.b)}`;
    case 'custom': {
      const b = contourBox(t.shape.outer);
      return `${n(b.maxX - b.minX)} × ${n(b.maxY - b.minY)}`;
    }
  }
}
