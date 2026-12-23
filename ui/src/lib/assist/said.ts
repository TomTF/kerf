/**
 * Which sizes of a plan the operator said, checked by Kerf and not by the model: what is not in
 * the words, and every number in the words the drawing does not show, becomes a row to tick
 * before the proposal can be taken over. It errs towards one row too many. Numbers the model read
 * from a photo are listed to compare with it; only one the drawing does not show is a row.
 */
import { boxOf, fieldOf, fieldsOf, isFree, places, shapeAt, type Field, type Plan, type Shape } from './plan';

/** A number in the text: `values` in mm (or plain), one for each way to read it. */
export interface Num {
  raw: string;
  values: number[];
  /** A thread (M10): stands for a hole a little larger or smaller. */
  thread: boolean;
}

/** A size by its place in the plan: shape 0 is the outline. */
export interface Ref {
  shape: number;
  field: Field;
}

/** One thing to tick. */
export type Row =
  /** A size read from the photo, as it is written there, that the drawing does not show. */
  | { kind: 'read'; raw: string }
  /** Listed by the model, in its words. `refs` empty: nothing to change. */
  | { kind: 'assumed'; label: string; reason: string; refs: Ref[] }
  /** Found by Kerf: a size that is not in the text. */
  | { kind: 'unsaid'; refs: Ref[] }
  /** Sides or corner radii of a polygon outline or cutout that are not in the text. */
  | { kind: 'sides'; shape: number; values: number[] }
  /** A free shape: how it runs is the model's own, to be looked at as a whole. Its overall size. */
  | { kind: 'free'; shape: number; w: number; h: number }
  /** Places left out, though the text does not speak of it. */
  | { kind: 'skipped'; shape: number }
  /** A number of the text that the drawing does not show. */
  | { kind: 'unused'; raw: string }
  /** Asked for, but this form cannot say it. */
  | { kind: 'missing'; text: string };

/** A size read from the photo, as it is written there, and where in the drawing it went. */
export interface Read {
  raw: string;
  refs: Ref[];
  shapes: number[];
}

export interface Review {
  rows: Row[];
  /** Sizes read from the photo that the drawing shows: nothing to tick, but to compare with the photo. */
  read: Read[];
  /** Sizes found in the text, equal ones once. */
  said: Ref[];
  /** Sizes that follow from the text without standing in it (the step between holes 15 from both edges). */
  follows: Ref[];
}

const near = (a: number, b: number) => Math.abs(a - b) < 0.051;

const WORDS: Record<string, number> = {
  zwei: 2, drei: 3, vier: 4, fünf: 5, fuenf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, elf: 11, zwölf: 12, zwoelf: 12, beide: 2, beiden: 2,
  two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, both: 2,
};
const LEFT_OUT = /weglass|weggelass|auslass|ausgelass|ohne|fehl|entfäll|nicht|kein|außer|ausser|skip|omit|leave|left out|without|except|missing|not\b|\bno\b/i;
const CENTRED = /mitt|zentr|cent(er|re)|middle|gleichmäßig|gleichmaessig|evenly|symmetri/i;
const TOP = /oben|top/i;

const UNIT: Record<string, number> = { mm: 1, cm: 10, dm: 100, m: 1000, zoll: 25.4, inch: 25.4, inches: 25.4, in: 25.4, '"': 25.4, '″': 25.4, '”': 25.4 };

/** "18 statt 15": the number after it is the one that no longer holds. */
const NO_LONGER = /(?:statt|anstelle von|instead of|rather than)\s+[^\s\d]{0,3}\s*$/i;

/** The numbers of a text that hold. `1.200` is both 1,2 and 1200: which one is meant shows in the drawing. */
export const numbersIn = (text: string): Num[] => split(text).holds;

/** The numbers of a text, those that another one takes the place of apart. */
function split(text: string): { holds: Num[]; old: Num[] } {
  const out: Num[] = [];
  const at: { end: number; start: number; unit: number }[] = [];
  const re = /(\d+)\s*\/\s*(\d+)(?=\s*(?:zoll|inch|in\b|["″”]))|\d+(?:[.,]\d+)*/gi;
  for (const x of text.matchAll(re)) {
    const raw = x[0];
    const start = x.index;
    const end = start + raw.length;
    const values: number[] = [];
    if (x[1] && x[2]) values.push(Number(x[1]) / Number(x[2]));
    else {
      const groups = raw.split(/[.,]/);
      if (groups.length === 1) values.push(Number(raw));
      else {
        // The last sign is the decimal one; groups of three may also be thousands.
        values.push(Number(`${groups.slice(0, -1).join('')}.${groups.at(-1)}`));
        if (groups.slice(1).every((g) => g.length === 3)) values.push(Number(groups.join('')));
      }
    }
    const unit = /^\s*(mm|cm|dm|m|zoll|inches|inch|in|["″”])(?![a-zäöüß0-9])/i.exec(text.slice(end));
    const thread = /(^|[^a-zäöüß])m$/i.test(text.slice(0, start));
    out.push({ raw: thread ? `M${raw}` : raw, values: values.filter(Number.isFinite), thread });
    at.push({ start, end, unit: thread ? 1 : (UNIT[(unit?.[1] ?? '').toLowerCase()] ?? 1) });
  }
  // "60 x 12 cm": the unit holds for the numbers joined to it as well.
  for (let i = out.length - 2; i >= 0; i--) {
    if (at[i]!.unit === 1 && at[i + 1]!.unit !== 1 && /^\s*[x×*]\s*$/i.test(text.slice(at[i]!.end, at[i + 1]!.start))) at[i]!.unit = at[i + 1]!.unit;
  }
  out.forEach((n, i) => {
    const u = at[i]!.unit;
    // The plain number stays readable too: "2 m" may be a count and a name.
    if (u !== 1) n.values.push(...n.values.map((v) => v * u));
  });
  const gone: boolean[] = [];
  // "4x ⌀9" is one size: with its first number the other one goes too.
  at.forEach((a, i) => gone.push(NO_LONGER.test(text.slice(0, a.start)) || (!!gone[i - 1] && /^\s*[x×*⌀ø]+\s*[⌀ø]?\s*$/i.test(text.slice(at[i - 1]!.end, a.start)))));
  for (const x of text.toLowerCase().matchAll(/[a-zäöüß]+/g)) {
    const v = WORDS[x[0]];
    if (v === undefined) continue;
    out.push({ raw: x[0], values: [v], thread: false });
    gone.push(NO_LONGER.test(text.slice(0, x.index)));
  }
  return { holds: out.filter((_, i) => !gone[i]), old: out.filter((_, i) => gone[i]) };
}

/** With more corners or cutouts than this a size between any two of them would fit every number. */
const MANY = 12;

/** How far the centres of the ends of a long hole lie from its middle, across or up; 0 for any other shape. */
function endOf(s: Shape, f: 'x' | 'y'): number {
  if (s.kind !== 'slot') return 0;
  const half = Math.abs(s.width - s.height) / 2;
  const turn = ((s.angle + (s.height > s.width ? 90 : 0)) * Math.PI) / 180;
  const e = half * Math.abs(f === 'x' ? Math.cos(turn) : Math.sin(turn));
  return e > 0.051 ? e : 0;
}

/** Everything about one shape that a number in the text can mean, by field; `drawn`: also what only a drawing gives. */
function meanings(p: Plan, i: number, drawn: boolean): Map<Field, number[]> {
  const s = shapeAt(p, i)!;
  const o = p.outline;
  const box = boxOf(o);
  // Edges of the outline in the plan's own numbers: a round one lies around the origin.
  const [x0, y0, x1, y1] = o.kind === 'circle' ? [box.minX, box.minY, box.maxX, box.maxY] : [0, 0, box.maxX - box.minX, box.maxY - box.minY];
  const own = boxOf(s);
  const r = s.repeat;
  const out = new Map<Field, number[]>();
  for (const f of fieldsOf(s)) {
    const v = fieldOf(s, f);
    if (f === 'diameter' || f === 'circle') out.set(f, [v, v / 2]);
    else if (f === 'corner') out.set(f, [v, v * 2]);
    else if (f === 'angle') out.set(f, [v, v + 360, -v, 90 - v, 90 + v, 180 - v]);
    else if (f === 'width' || f === 'height') {
      const slot = s.kind === 'slot' && s.width !== s.height;
      const long = s.width > s.height ? 'width' : 'height';
      // A long hole is often given between the centres of its ends.
      // Its breadth also by the radius of the ends.
      out.set(f, !slot ? [v] : f === long ? [v, Math.abs(s.width - s.height)] : [v, v / 2]);
    } else if (f === 'x' || f === 'y') {
      if (i === 0) continue;
      const [lo, hi, a, b, step, n] = f === 'x' ? [x0, x1, own.minX, own.maxX, r.dx, r.kind === 'grid' ? r.columns : r.count] : [y0, y1, own.minY, own.maxY, r.dy, r.kind === 'grid' ? r.rows : r.count];
      const along = r.kind === 'row' || r.kind === 'grid' ? step * (n - 1) : 0;
      const [first, last] = [Math.min(v, v + along), Math.max(v, v + along)];
      const c = (lo + hi) / 2;
      // From the edges to the centre or the rim, from the middle, and the whole way across.
      const vs = [first - lo, hi - last, first + a - lo, hi - last - b, first - c, last - c, last - first, v];
      if (drawn) {
        // A long hole is drawn with the centres of its two ends: sizes go to either one.
        const e = endOf(s, f);
        if (e) vs.push(first - e - lo, first + e - lo, hi - last - e, hi - last + e, first - e - c, last + e - c);
        // From an inner edge of the outline (a step), and from one cutout to the next.
        const marks = [
          ...(o.kind === 'polygon' && !isFree(o) && o.points.length <= MANY ? o.points.map((q) => q[f] + o[f]) : []),
          ...(p.cutouts.length <= MANY ? p.cutouts.flatMap((q) => (q === s ? [] : [q[f], q[f] + endOf(q, f), q[f] - endOf(q, f)])) : []),
        ];
        for (const k of marks) for (const at of e ? [v, v - e, v + e] : [v]) if (Math.abs(at - k) > 0.051) vs.push(Math.abs(at - k));
      }
      out.set(f, vs);
    } else if (f === 'dx' || f === 'dy') {
      const n = r.kind === 'grid' ? (f === 'dx' ? r.columns : r.rows) : r.count;
      const size = f === 'dx' ? own.maxX - own.minX : own.maxY - own.minY;
      out.set(f, [Math.abs(v), Math.abs(v) * (n - 1), Math.abs(v) - size]);
    } else if (f === 'count' || f === 'columns' || f === 'rows') out.set(f, [v, places(s), r.kind === 'grid' ? r.columns * r.rows : v]);
    else out.set(f, [v, v + 360, v - 360, 360 - v]);
  }
  return out;
}

/** Lengths, radii and directions of a polygon that a number in the text can mean, the ones to check first. */
function polygonSizes(s: Shape): { check: { v: number; also: number[] }[]; all: number[] } {
  const ps = s.points;
  const check: { v: number; also: number[] }[] = [];
  const all: number[] = [];
  ps.forEach((p, i) => {
    const q = ps[(i + 1) % ps.length]!;
    const dx = Math.abs(q.x - p.x);
    const dy = Math.abs(q.y - p.y);
    const l = Math.hypot(dx, dy);
    if (l < 1e-6) return;
    const slope = (Math.atan2(dy, dx) * 180) / Math.PI;
    if (dx < 1e-6 || dy < 1e-6) check.push({ v: l, also: [] });
    // Slanted: given by its length, its run, its rise or its angle.
    else check.push({ v: l, also: [dx, dy, slope, 90 - slope] });
    all.push(l, dx, dy, slope, 90 - slope, 180 - slope);
    if (p.r > 0) {
      check.push({ v: p.r, also: [p.r * 2] });
      all.push(p.r, p.r * 2);
    }
  });
  const xs = ps.map((p) => p.x);
  const ys = ps.map((p) => p.y);
  for (const list of [xs, ys]) for (const a of list) for (const b of list) if (a > b + 1e-6) all.push(a - b);
  return { check, all };
}

/** Across the flats and the corners of an equal-sided polygon: one of them gives all of it. */
function regular(s: Shape): number[] {
  const n = s.points.length;
  const l = s.points.map((p, i) => Math.hypot(p.x - s.points[(i + 1) % n]!.x, p.y - s.points[(i + 1) % n]!.y));
  if (n < 3 || l.some((v) => Math.abs(v - l[0]!) > 0.05)) return [];
  const c = { x: s.points.reduce((a, p) => a + p.x, 0) / n, y: s.points.reduce((a, p) => a + p.y, 0) / n };
  const radii = s.points.map((p) => Math.hypot(p.x - c.x, p.y - c.y));
  if (radii.some((v) => Math.abs(v - radii[0]!) > 0.05)) return [];
  const R = radii[0]!;
  const flat = R * Math.cos(Math.PI / n);
  return [R, 2 * R, flat, 2 * flat, l[0]!];
}

/** Width and height of a shape as it lies. */
const extent = (s: Shape) => {
  const b = boxOf(s);
  return { w: b.maxX - b.minX, h: b.maxY - b.minY };
};

/** Compares a plan with the words and the photo it came from. */
export function review(plan: Plan, text: string): Review {
  const { holds: words, old } = split(text);
  const photo = plan.read.map((raw) => ({ raw, nums: numbersIn(raw) })).filter((e) => e.nums.length);
  const nums = [...words, ...photo.flatMap((e) => e.nums)];
  const says = (n: Num, vs: number[]) => !n.thread && n.values.some((v) => vs.some((x) => near(x, v)));
  const inText = (vs: number[]) => nums.some((n) => says(n, vs));
  const rows: Row[] = [];
  const said: Ref[] = [];
  const follows: Ref[] = [];
  const shapes = [plan.outline, ...plan.cutouts];
  const means = shapes.map((_, i) => meanings(plan, i, photo.length > 0));
  const key = (r: Ref) => `${r.shape}.${r.field}`;

  /** The same size on shapes alike: changed and ticked together. */
  const alike = (r: Ref): Ref[] => {
    const s = shapes[r.shape]!;
    const v = fieldOf(s, r.field);
    if (r.shape === 0 || r.field === 'x' || r.field === 'y') return [r];
    return shapes.flatMap((o, i) => (i > 0 && o.kind === s.kind && o.repeat.kind === s.repeat.kind && fieldsOf(o).includes(r.field) && near(fieldOf(o, r.field), v) ? [{ shape: i, field: r.field }] : []));
  };

  const done = new Set<string>();
  /** Sizes the model listed as its own doing; one read from the photo can be among them. */
  const told: Ref[] = [];
  for (const a of plan.assumptions) {
    const s = shapeAt(plan, a.shape);
    const ok = s && a.field !== 'none' && fieldsOf(s).includes(a.field) && !(a.shape === 0 && (a.field === 'x' || a.field === 'y'));
    const refs = ok ? alike({ shape: a.shape, field: a.field as Field }) : [];
    if (refs.length && refs.every((r) => done.has(key(r)))) continue;
    refs.forEach((r) => done.add(key(r)));
    told.push(...refs);
    rows.push({ kind: 'assumed', label: a.label, reason: a.reason, refs });
  }

  const round = plan.outline.kind === 'circle';
  shapes.forEach((s, i) => {
    for (const [field, vs] of means[i]!) {
      const ref = { shape: i, field };
      if (done.has(key(ref))) continue;
      const v = fieldOf(s, field);
      const r = s.repeat;
      let ok = inText(vs);
      if (field === 'x' || field === 'y') {
        const middle = vs[4]! + vs[5]!;
        const centred = Math.abs(middle) < 0.051;
        // In a round part the centre goes without saying; elsewhere it has to be said.
        if (centred && (round || CENTRED.test(text))) ok = true;
        if (round && r.kind === 'circle' && near(v, 0)) ok = true;
        // At its edge by the same distance as the other way, which was said.
        if (ok && !(round && centred)) (inText(vs) ? said : follows).push(ref);
        if (!ok) rows.push({ kind: 'unsaid', refs: [ref] });
        done.add(key(ref));
        continue;
      }
      if (field === 'dx' || field === 'dy') {
        // The step follows when both ends are given ("15 vom Rand"), or it is spread evenly.
        const pos = means[i]!.get(field === 'dx' ? 'x' : 'y')!;
        const ends = (inText([pos[0]!]) && inText([pos[1]!])) || (inText([pos[2]!]) && inText([pos[3]!]));
        if (ends) ok = true;
      }
      // A square is given by one number, and one place in a line needs none.
      if ((field === 'columns' || field === 'rows') && v === 1) continue;
      if (field === 'start' && near(v, 0) && TOP.test(text)) ok = true;
      const refs = alike(ref);
      refs.forEach((x) => done.add(key(x)));
      // "4 in den Ecken" says neither columns nor rows.
      if (ok) (inText(field === 'columns' || field === 'rows' ? [v] : vs) ? said : follows).push(refs[0]!);
      // How many there are shows in the photo; a drawing seldom writes it down.
      else if (!photo.length || !(field === 'count' || field === 'columns' || field === 'rows')) rows.push({ kind: 'unsaid', refs });
    }
    if (isFree(s)) rows.push({ kind: 'free', shape: i, ...extent(s) });
    else if (s.kind === 'polygon') {
      const reg = regular(s);
      if (!(reg.length && inText(reg))) {
        const known = nums.filter((n) => !n.thread).flatMap((n) => n.values);
        // A side may be what is left of a whole: a difference or sum of two numbers in the text.
        const follows = (v: number) => known.some((a) => near(a, v) || known.some((b) => near(Math.abs(a - b), v) || near(a + b, v) || near(Math.abs(a - 2 * b), v) || near(Math.abs(a - b) / 2, v)));
        const open = polygonSizes(s).check.filter((c) => ![c.v, ...c.also].some(follows)).map((c) => c.v);
        const values = open.filter((v, k) => open.findIndex((w) => near(v, w)) === k);
        if (values.length) rows.push({ kind: 'sides', shape: i, values });
      }
    }
    if (s.repeat.skip.length && !LEFT_OUT.test(text)) rows.push({ kind: 'skipped', shape: i });
  });

  // What the text says and the drawing does not show.
  const box = boxOf(plan.outline);
  // Of a free shape only its size counts: among all its differences any number would be found.
  const ofPolygons = shapes.flatMap((s) => (isFree(s) ? Object.values(extent(s)) : s.kind === 'polygon' ? [...polygonSizes(s).all, ...regular(s)] : []));
  const all: number[] = [box.maxX - box.minX, box.maxY - box.minY, ...means.flatMap((x) => [...x.values()].flat()), ...ofPolygons];
  const count = plan.cutouts.map(places);
  all.push(count.reduce((a, b) => a + b, 0), ...shapes.slice(1).map((s) => shapes.slice(1).reduce((n, o) => n + (o.kind === s.kind && near(o.diameter, s.diameter) && near(o.width, s.width) && near(o.height, s.height) ? places(o) : 0), 0)));
  // Two circles inside one another are often given by the width of the ring.
  if (round) for (const c of plan.cutouts) if (c.kind === 'circle' && c.repeat.kind === 'none') all.push((plan.outline.diameter - c.diameter) / 2);
  const corners = plan.outline.kind === 'rect' || plan.cutouts.some((c) => c.kind === 'rect') ? [4] : [];
  const circles = plan.cutouts.filter((c) => c.kind === 'circle').map((c) => c.diameter);
  const forThread = (n: Num, d: number) => n.values.some((v) => d >= v * 0.75 && d <= v * 1.2 + 1);
  const used = (n: Num) => (n.thread ? circles.some((d) => forThread(n, d)) : n.values.some((v) => all.some((x) => near(Math.abs(x), v))));
  // "Sechseck, 6 Ecken": said in words, in a photo it is a size.
  corners.push(...shapes.flatMap((s) => (s.kind === 'polygon' && !isFree(s) ? [s.points.length] : [])));
  const usedInWords = (n: Num) => used(n) || (!n.thread && n.values.some((v) => corners.includes(v)));
  const seen = new Set<string>();
  for (const n of words) {
    if (seen.has(n.raw)) continue;
    seen.add(n.raw);
    if (!usedInWords(n)) rows.push({ kind: 'unused', raw: n.raw });
  }
  for (const text of plan.missing) rows.push({ kind: 'missing', text });
  if (!photo.length) return { rows, read: [], said, follows };

  // What the photo says: every size of it, unless the operator said the same.
  const equal = (a: Num, b: Num) => a.thread === b.thread && a.values.some((v) => b.values.some((w) => near(v, w)));
  /** The values a size was looked up by. */
  const valuesOf = (r: Ref) => (r.field === 'columns' || r.field === 'rows' ? [fieldOf(shapes[r.shape]!, r.field)] : (means[r.shape]!.get(r.field) ?? []));
  /** Those a drawing gives first: a place from the left and the bottom edge, any other size as it is or by its half. */
  const plainly = (r: Ref) => {
    if (r.field !== 'x' && r.field !== 'y') return valuesOf(r);
    const v = means[r.shape]!.get(r.field)?.[0];
    const e = endOf(shapes[r.shape]!, r.field);
    return v === undefined ? [] : [v, v - e, v + e];
  };
  /** The size as it stands on the drawing: a long hole between the centres of its ends too. */
  const asDrawn = (r: Ref) => (shapes[r.shape]!.kind === 'slot' && (r.field === 'width' || r.field === 'height') ? valuesOf(r).filter((v) => !near(v, fieldOf(shapes[r.shape]!, r.field) / 2)) : [fieldOf(shapes[r.shape]!, r.field)]);
  const known = [...said, ...told];
  const read: Read[] = [];
  const lost: Row[] = [];
  for (const { raw, nums: ns } of photo) {
    if (ns.every((n) => words.some((w) => equal(n, w)))) continue;
    const shown = ns.every(used);
    // Read wrong before and put right by the operator: no longer in the drawing, nothing to check.
    if (!shown && ns.every((n) => used(n) || old.some((o) => equal(n, o)))) continue;
    if (!shown) {
      lost.push({ kind: 'read', raw });
      continue;
    }
    // Many a number fits by chance (⌀10 is twice a corner of 5): the sign decides, then the size as it is.
    const kind: Field[] = /[⌀ø]/i.test(raw) ? ['diameter', 'circle'] : /(^|[^a-z])r\s*\d/i.test(raw) ? ['corner'] : [];
    const best = (rs: Ref[], ok: (r: Ref) => boolean) => (rs.some(ok) ? rs.filter(ok) : rs);
    const to = ns.flatMap((n) => best(best(best(known.filter((r) => says(n, valuesOf(r))), (r) => kind.includes(r.field)), (r) => says(n, plainly(r))), (r) => says(n, asDrawn(r))));
    const at = shapes.flatMap((s, i) => {
      const own = isFree(s) ? Object.values(extent(s)) : s.kind === 'polygon' ? [...polygonSizes(s).all, ...regular(s)] : [];
      return ns.some((n) => says(n, own) || (n.thread && s.kind === 'circle' && i > 0 && forThread(n, s.diameter))) ? [i] : [];
    });
    // A side of that length says more than a place that only fits by a difference.
    const refs = known.filter((r) => to.includes(r) && (!at.length || ns.some((n) => says(n, plainly(r)))));
    read.push({ raw, refs, shapes: [...new Set([...refs.map((r) => r.shape), ...at])] });
  }
  const byWords = (r: Ref) => words.some((n) => says(n, valuesOf(r)));
  return { rows: [...lost, ...rows], read, said: said.filter(byWords), follows };
}
