/**
 * Sample sketches for the browser preview (`?view=draw&draw=sketch&demo=…`), one per state of
 * the design (Z2, Z3a to Z3d). Each builds into an empty sketch and says what is chosen then.
 */
import { addCon, addEnt, addPoint, type Pattern, type Sketch } from './model';

/** What the panel shows after loading a sample. */
export type DemoView = { sel: number[]; panel?: number; copy?: { pat: number; index: number } };
export type DemoName = 'plate' | 'gusset' | 'gap' | 'strip' | 'row' | 'copy' | 'flange' | 'grid' | 'check' | 'holes' | 'help' | 'discs' | 'noref';
export const DEMOS: DemoName[] = ['plate', 'gusset', 'gap', 'strip', 'row', 'copy', 'flange', 'grid', 'check', 'holes', 'help', 'discs', 'noref'];

/** A plate w × h from (0, 0) and its four lines (bottom, right, top, left), all sizes set. */
function plate(s: Sketch, w: number, h: number): number[] {
  const p = [addPoint(s, 0, 0), addPoint(s, w, 0), addPoint(s, w, h), addPoint(s, 0, h)];
  const l = p.map((a, i) => addEnt(s, { kind: 'line', a, b: p[(i + 1) % 4]! }));
  addCon(s, { kind: 'horizontal', e: l[0]! });
  addCon(s, { kind: 'vertical', e: l[1]! });
  addCon(s, { kind: 'horizontal', e: l[2]! });
  addCon(s, { kind: 'vertical', e: l[3]! });
  addCon(s, { kind: 'length', e: l[0]!, value: w });
  addCon(s, { kind: 'length', e: l[3]!, value: h });
  return l;
}

/** Holds the centre of `e` at (x, y) from the left and bottom lines of a plate. */
function at(s: Sketch, sides: number[], e: number, x: number, y: number) {
  addCon(s, { kind: 'distance', e: sides[3]!, f: e, value: x, side: 1 });
  addCon(s, { kind: 'distance', e: sides[0]!, f: e, value: y, side: 1 });
}

function hole(s: Sketch, x: number, y: number, d: number): number {
  const c = addEnt(s, { kind: 'circle', c: addPoint(s, x, y), r: d / 2 });
  addCon(s, { kind: 'radius', e: c, value: d / 2 });
  return c;
}

/** Z2: a plate 160 × 90 with a hole and a cut corner, every size set. */
function cornerPlate(s: Sketch): DemoView {
  const p = [addPoint(s, 0, 0), addPoint(s, 160, 0), addPoint(s, 160, 70), addPoint(s, 140, 90), addPoint(s, 0, 90)];
  const l = p.map((a, i) => addEnt(s, { kind: 'line', a, b: p[(i + 1) % 5]! }));
  addCon(s, { kind: 'horizontal', e: l[0]! });
  addCon(s, { kind: 'vertical', e: l[1]! });
  addCon(s, { kind: 'horizontal', e: l[3]! });
  addCon(s, { kind: 'vertical', e: l[4]! });
  addCon(s, { kind: 'length', e: l[0]!, value: 160 });
  addCon(s, { kind: 'length', e: l[4]!, value: 90 });
  addCon(s, { kind: 'length', e: l[1]!, value: 70 });
  addCon(s, { kind: 'angle', e: l[2]!, value: 45, side: -1 });
  const c = hole(s, 45, 45, 30);
  at(s, [l[0]!, l[1]!, l[3]!, l[4]!], c, 45, 45);
  return { sel: [] };
}

/** Z2: a gusset whose upright has no length yet (one size open). */
function gusset(s: Sketch, closed: boolean): DemoView {
  const p = [addPoint(s, 0, 0), addPoint(s, 150, 0), addPoint(s, 0, 100)];
  const bottom = addEnt(s, { kind: 'line', a: p[0]!, b: p[1]! });
  const up = addEnt(s, { kind: 'line', a: p[2]!, b: p[0]! });
  if (closed) addEnt(s, { kind: 'line', a: p[1]!, b: p[2]! });
  addCon(s, { kind: 'horizontal', e: bottom });
  addCon(s, { kind: 'vertical', e: up });
  addCon(s, { kind: 'length', e: bottom, value: 150 });
  return { sel: closed ? [up] : [] };
}

/** Z3a: a strip 280 × 40 with its first hole ⌀ 10 chosen. */
function strip(s: Sketch): { view: DemoView; c: number } {
  const sides = plate(s, 280, 40);
  const c = hole(s, 20, 20, 10);
  at(s, sides, c, 20, 20);
  return { view: { sel: [c] }, c };
}

/** Z3, Z3d: the strip with a row of 7 edge to edge. */
function row(s: Sketch, copy: boolean): DemoView {
  const { c } = strip(s);
  const p: Pattern = { id: s.next++, of: [c], skip: [], kind: 'row', dir: 'x', sign: 1, n: 7, spread: 'edges', step: 40, edge: 20 };
  s.pats.push(p);
  return copy ? { sel: [], copy: { pat: p.id, index: 3 } } : { sel: [c], panel: p.id };
}

/** Z3b: a flange ⌀ 350 with a bore ⌀ 100 and 8 holes ⌀ 26 on ⌀ 240, the second one left out. */
function flange(s: Sketch): DemoView {
  const m = addPoint(s, 0, 0);
  const outer = addEnt(s, { kind: 'circle', c: m, r: 175 });
  const bore = addEnt(s, { kind: 'circle', c: m, r: 50 });
  addCon(s, { kind: 'radius', e: outer, value: 175 });
  addCon(s, { kind: 'radius', e: bore, value: 50 });
  const c = hole(s, 0, 120, 26);
  addCon(s, { kind: 'distance', e: bore, f: c, value: 120, side: 1 });
  const p: Pattern = { id: s.next++, of: [c], skip: [1], kind: 'circle', about: m, n: 8, whole: true, span: 360 };
  s.pats.push(p);
  return { sel: [c], panel: p.id };
}

/** Z3c: a plate 230 × 140 with a grid 5 × 3 of squares 14 × 14 that runs over the right edge. */
function grid(s: Sketch, open: boolean): DemoView {
  const sides = plate(s, 230, 140);
  const q = [addPoint(s, 18, 18), addPoint(s, 32, 18), addPoint(s, 32, 32), addPoint(s, 18, 32)];
  const l = q.map((a, i) => addEnt(s, { kind: 'line', a, b: q[(i + 1) % 4]! }));
  addCon(s, { kind: 'horizontal', e: l[0]! });
  addCon(s, { kind: 'vertical', e: l[1]! });
  addCon(s, { kind: 'horizontal', e: l[2]! });
  addCon(s, { kind: 'vertical', e: l[3]! });
  addCon(s, { kind: 'length', e: l[0]!, value: 14 });
  addCon(s, { kind: 'length', e: l[3]!, value: 14 });
  addCon(s, { kind: 'distance', e: sides[3]!, f: l[3]!, value: 18, side: 1 });
  addCon(s, { kind: 'distance', e: sides[0]!, f: l[0]!, value: 18, side: 1 });
  const p: Pattern = { id: s.next++, of: l, skip: [], kind: 'grid', nx: 5, ny: 3, dx: 50, dy: 45, sx: 1, sy: 1, stagger: false };
  s.pats.push(p);
  return open ? { sel: [...l], panel: p.id } : { sel: [] };
}

/**
 * Z4: "Nur Löcher", a row of 4 holes ⌀ 12, 50 apart, 25 from the left edge and 20 from the front
 * edge of an angle on the table; the two edges are helper lines meeting at the reference corner.
 * `help`: the front edge chosen; `ref`: false leaves out the left edge (no reference yet).
 */
function holeRow(s: Sketch, sel: 'none' | 'help', ref = true): DemoView {
  s.holes = true;
  const o = addPoint(s, 0, 0);
  const front = addEnt(s, { kind: 'line', a: o, b: addPoint(s, 210, 0), help: true });
  addCon(s, { kind: 'horizontal', e: front });
  addCon(s, { kind: 'length', e: front, value: 210 });
  const sides = [front, front, front, front];
  if (ref) {
    // Downwards, so the holes lie on its left like on a plate's left side.
    const left = addEnt(s, { kind: 'line', a: addPoint(s, 0, 45), b: o, help: true });
    addCon(s, { kind: 'vertical', e: left });
    addCon(s, { kind: 'length', e: left, value: 45 });
    sides[3] = left;
  }
  const c = hole(s, 25, 20, 12);
  if (ref) at(s, sides, c, 25, 20);
  else addCon(s, { kind: 'distance', e: front, f: c, value: 20, side: 1 });
  s.pats.push({ id: s.next++, of: [c], skip: [], kind: 'row', dir: 'x', sign: 1, n: 4, spread: 'step', step: 50, edge: 25 });
  return { sel: sel === 'help' ? [front] : [] };
}

/** Four separate discs ⌀ 12 in "Teil mit Umriss": the sketch asks whether holes were meant. */
function discs(s: Sketch): DemoView {
  for (let i = 0; i < 4; i++) hole(s, 25 + 50 * i, 20, 12);
  return { sel: [] };
}

/**
 * Builds sample `name` into the empty sketch `s`:
 * - `plate` (Z2, all sizes set), `gusset` (Z2, one size open, its line chosen), `gap` (Z2 with
 *   the finding "not closed" and "Mit einer Linie schließen"),
 * - `strip` (Z3a), `row` (Z3, row edge to edge), `copy` (Z3d, the fourth hole tapped),
 * - `flange` (Z3b, bolt circle with one hole left out), `grid` (Z3c, grid with its check and
 *   two ways out), `check` (the same grid, nothing chosen: the finding over the canvas),
 * - `holes` (Z4, "Nur Löcher"), `help` (Z4 with the front edge chosen), `noref` (Z4 without the
 *   left edge: no reference yet), `discs` (separate discs: the question "Löcher in ein Teil?").
 */
export function buildDemo(name: DemoName, s: Sketch): DemoView {
  switch (name) {
    case 'plate':
      return cornerPlate(s);
    case 'gusset':
      return gusset(s, true);
    case 'gap':
      return gusset(s, false);
    case 'strip':
      return strip(s).view;
    case 'row':
      return row(s, false);
    case 'copy':
      return row(s, true);
    case 'flange':
      return flange(s);
    case 'grid':
      return grid(s, true);
    case 'check':
      return grid(s, false);
    case 'holes':
      return holeRow(s, 'none');
    case 'help':
      return holeRow(s, 'help');
    case 'noref':
      return holeRow(s, 'none', false);
    case 'discs':
      return discs(s);
  }
}
