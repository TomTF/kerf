/** What the panels say about a pattern, in the UI language (Z3, Z3d). */
import { num } from '../i18n/format';
import { m } from '../i18n/i18n.svelte';
import type { Pattern, Sketch } from './model';
import { circleAt, look, rowStep, total } from './pattern';

const fmt = (v: number) => num(v, 1);

/** The template by what it is: "Loch ⌀ 10", "Vierkant 14 × 14", "3 Formen". */
export function templateText(s: Sketch, of: number[]): string {
  const t = m().draw.sketch.pattern.look;
  const l = look(s, of);
  if (l.kind === 'hole') return t.hole(fmt(l.d));
  if (l.kind === 'many') return t.many(l.n);
  return t[l.kind](fmt(l.w), fmt(l.h));
}

/** "Muster aus Loch ⌀ 10". */
export const patternTitle = (s: Sketch, p: Pattern) => m().draw.sketch.pattern.title(templateText(s, p.of));

/** One line about a pattern: "Reihe · 7 · Rand 20", "Lochkreis · 8 · ⌀ 240". */
export function patternLine(s: Sketch, p: Pattern): string {
  const t = m().draw.sketch.pattern;
  if (p.kind === 'row') return p.spread === 'edges' ? t.rowEdges(p.n, fmt(p.edge)) : t.rowStep(p.n, fmt(rowStep(s, p)));
  if (p.kind === 'mirror') return typeof p.axis === 'number' ? m().draw.sketch.mirror.title : `${m().draw.sketch.mirror.title} · ${m().draw.sketch.con[p.axis === 'v' ? 'vertical' : 'horizontal']}`;
  if (p.kind === 'grid') return t.grid(p.nx, p.ny, fmt(p.dx), fmt(p.dy));
  return t.circle(total(p), fmt(circleAt(s, p).r * 2));
}
