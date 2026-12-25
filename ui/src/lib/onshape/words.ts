import { contourBox } from '../cam/layout';
import type { Cut } from '../cam/types';
import { fmt } from '../cam/draw.svelte';
import { m } from '../i18n/i18n.svelte';
import type { Failure } from './backend';
import { sameSheet } from './names';
import { isFace, isView, type Item } from './studio.svelte';

/** Why it did not work, in the UI language. */
export const failureText = (f: Failure): string => m().onshape.failure[f.kind];

export function sizeOf(c: Cut): string {
  const b = contourBox(c.shape.outer);
  return `${fmt(b.maxX - b.minX)} × ${fmt(b.maxY - b.minY)} mm`;
}
const holes = (c: Cut) => (c.shape.holes.length ? [m().draw.holes(c.shape.holes.length)] : []);

/** The outline of a part and a sketch say nothing about the sheet they are for. */
const saysThickness = (c: Cut) => c.key === 'flat' || isFace(c);

/** How thick what is cut is, and whether that is another sheet than the one `sheet` mm thick. */
export function thickness(cuts: Cut[], sheet: number): { text: string; wrong: boolean; mm: number | null } | null {
  const all = cuts.filter(saysThickness);
  if (!all.length) return null;
  const c = all.find((x) => x.thickness === null || !sameSheet(x.thickness, sheet)) ?? all[0]!;
  const t = m().onshape;
  if (c.thickness === null) return { text: t.unknown, wrong: true, mm: null };
  const wrong = !sameSheet(c.thickness, sheet);
  return { text: wrong ? t.wrongSheet(fmt(c.thickness), fmt(sheet)) : t.thick(fmt(c.thickness)), wrong, mm: c.thickness };
}

/** Under its tile; `warns` only where it is ticked. */
export function tileNote(i: Item, ticked: boolean, sheet: number): { text: string; warns: boolean } {
  const t = m().onshape;
  const first = i.cuts[0];
  if (i.sketch?.dxf) return { text: t.notClosed, warns: false };
  if (!first) return { text: t.unread, warns: false };
  const thick = thickness(i.cuts, sheet);
  if (ticked && thick?.wrong) {
    const text = thick.mm === null ? thick.text : i.cuts.length > 1 ? t.facesThick(i.cuts.length, fmt(thick.mm)) : t.wrongShort(fmt(thick.mm), fmt(sheet));
    return { text, warns: true };
  }
  if (i.part && i.part.kind !== 'solid') {
    if (!thick || thick.mm === null) return { text: t.unknown, warns: false };
    return { text: (i.part.kind === 'bent' ? t.bentShort : t.thick)(fmt(thick.mm)), warns: false };
  }
  if (isView(first)) return { text: i.part!.proposed?.startsWith('view:') ? t.onlyOutline : t.outline, warns: false };
  return { text: i.cuts.length > 1 ? (i.part ? t.faces : t.shapes)(i.cuts.length) : sizeOf(first), warns: false };
}

/** What is cut of it, without how thick. */
export function facts(i: Item): string {
  const t = m().onshape;
  const c = i.cuts[0];
  if (!c) return '';
  if (i.cuts.length > 1) return i.part ? t.becomes(i.cuts.length) : [t.shapes(i.cuts.length), i.cuts.map(sizeOf).join(', ')].join(' · ');
  const side = isFace(c) && c.side ? [t.sides[c.side]] : isView(c) ? [t.outlineFrom[c.key.slice(5) as 'top']] : [];
  return [...side, sizeOf(c), ...holes(c), ...(i.part?.kind === 'bent' ? [t.bent] : [])].join(' · ');
}

/** Of one face or outline in the large view. */
export function cutFacts(c: Cut): string {
  const t = m().onshape;
  const thick = saysThickness(c) ? [c.thickness === null ? t.unknown : t.thick(fmt(c.thickness))] : [];
  const deep = c.depth === null ? [] : [(c.key === 'view:top' ? t.height : t.depth)(fmt(c.depth))];
  return [...(isFace(c) && c.side ? [t.sides[c.side]] : []), sizeOf(c), ...holes(c), ...thick, ...deep].join(' · ');
}
