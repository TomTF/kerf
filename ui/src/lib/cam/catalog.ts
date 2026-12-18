/** The part templates as the operator sees them: names, fields, start values. */
import { contourBox } from './layout';
import type { Template, TemplateKind } from './types';
import { m } from '../i18n/i18n.svelte';
import { num } from '../i18n/format';
import type { Messages } from '../i18n/de';

type FieldName = keyof Messages['draw']['templates']['field'];
type Kind = Exclude<TemplateKind, 'custom'>;

export interface Field {
  key: string;
  /** In the UI language (a getter: it follows a switch). */
  readonly label: string;
  /** Whole numbers only (counts). */
  int?: boolean;
  min: number;
  max: number;
}

export interface TemplateInfo {
  kind: TemplateKind;
  /** In the UI language (a getter: it follows a switch). */
  readonly name: string;
  fields: Field[];
  start: Template;
}

const field = (key: string, name: FieldName, f: Omit<Field, 'key' | 'label'>): Field => ({
  key,
  get label() {
    return m().draw.templates.field[name];
  },
  ...f,
});
const mm = (key: string, name: FieldName, min = 0.5, max = 1500): Field => field(key, name, { min, max });
const count = (key: string, name: FieldName, max: number): Field => field(key, name, { int: true, min: 1, max });
const template = (kind: Kind, fields: Field[], start: Template): TemplateInfo => ({
  kind,
  get name() {
    return m().draw.templates.name[kind];
  },
  fields,
  start,
});

export const TEMPLATES: TemplateInfo[] = [
  template('rect', [mm('w', 'width'), mm('h', 'height'), mm('r', 'cornerRadius', 0)], { kind: 'rect', w: 200, h: 100, r: 0 }),
  template(
    'holePlate',
    [
      mm('w', 'width'),
      mm('h', 'height'),
      mm('r', 'cornerRadius', 0),
      mm('holeD', 'holeD'),
      mm('inset', 'inset'),
      count('nx', 'holesX', 50),
      count('ny', 'holesY', 50),
    ],
    { kind: 'holePlate', w: 150, h: 150, r: 10, holeD: 14, inset: 20, nx: 2, ny: 2 },
  ),
  template('circle', [mm('d', 'diameter')], { kind: 'circle', d: 100 }),
  template('ring', [mm('d', 'outerD'), mm('dIn', 'innerD')], { kind: 'ring', d: 120, dIn: 60 }),
  template(
    'flange',
    [mm('d', 'outerD'), mm('dIn', 'bore', 0), mm('pcd', 'pcd'), mm('holeD', 'holeD'), count('n', 'holeCount', 64)],
    { kind: 'flange', d: 200, dIn: 60, n: 6, pcd: 150, holeD: 14 },
  ),
  template('slot', [mm('l', 'length'), mm('w', 'width')], { kind: 'slot', l: 120, w: 40 }),
  template('gusset', [mm('a', 'legX'), mm('b', 'legY'), mm('c', 'notch', 0)], { kind: 'gusset', a: 150, b: 150, c: 15 }),
  template('angle', [mm('a', 'legX'), mm('b', 'legY'), mm('t', 'width')], { kind: 'angle', a: 150, b: 100, t: 40 }),
];

export function templateInfo(kind: TemplateKind): TemplateInfo {
  return TEMPLATES.find((t) => t.kind === kind)!;
}

/** Short size text for lists, e.g. "200 × 100" or "⌀ 120", decimals as the UI language writes them. */
export function templateSize(t: Template): string {
  const n = (v: number) => num(v, 1);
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

/**
 * The name a part gets when none is typed: the template with its main size, so variants tell
 * apart in the library ("Lochplatte 200 × 140", "Flansch ⌀ 350").
 */
export function templateName(t: Template): string {
  if (t.kind === 'custom') return templateSize(t);
  const n = (v: number) => num(v, 1);
  const size = t.kind === 'circle' || t.kind === 'ring' || t.kind === 'flange' ? `⌀ ${n(t.d)}` : templateSize(t);
  return `${templateInfo(t.kind).name} ${size}`;
}
