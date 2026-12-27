/**
 * "Teil beschreiben" (Design-Konzept 13): the form in which a language model describes a part. It
 * is plain on purpose: an outline, cutouts, and repeats of them, every size a number of its own.
 * Kerf draws the sketch from it (build.ts) and checks the numbers against the words (said.ts), so
 * a model cannot slip anything past the operator, whichever provider it comes from.
 */

import { roundings } from '../sketch/contour';

export type ShapeKind = 'rect' | 'circle' | 'slot' | 'polygon';
export type RepeatKind = 'none' | 'row' | 'grid' | 'circle';

/** A repeat of a cutout. Row and grid start at (x, y); a bolt circle has its centre there. */
export interface Repeat {
  kind: RepeatKind;
  /** Places of a row or bolt circle, left-out ones included. */
  count: number;
  columns: number;
  rows: number;
  /** Step to the next one (row), between columns (grid). */
  dx: number;
  /** Step to the next one (row), between rows (grid). */
  dy: number;
  /** Bolt circle: its diameter, and where the first one sits (degrees clockwise from the top). */
  diameter: number;
  start: number;
  /** Places left out, from 0: along the row, row by row in a grid, clockwise on a bolt circle. */
  skip: number[];
}

/**
 * One closed shape. (x, y) is its centre; for a polygon the origin of `points`. The part's own
 * origin is the lower left corner of the outline's box, for a round outline its centre.
 */
export interface Shape {
  kind: ShapeKind;
  x: number;
  y: number;
  width: number;
  height: number;
  diameter: number;
  /** Radius of all four corners of a rect. */
  corner: number;
  /** Degrees, counter-clockwise. */
  angle: number;
  /**
   * Corners of a polygon in order, `r` rounds one: a radius, 0 for sharp, or SOFT. `b` (only from a
   * photo): the side after it is an arc, tan(sweep / 4), positive counter-clockwise.
   */
  points: { x: number; y: number; r: number; b?: number }[];
  repeat: Repeat;
}

/** The `r` of a corner as round as its sides leave room for. A number, so the form stays as simple as it is. */
export const SOFT = -1;

/** A size that can be changed in the proposal, by name. */
export type Field = 'width' | 'height' | 'diameter' | 'corner' | 'angle' | 'x' | 'y' | 'count' | 'columns' | 'rows' | 'dx' | 'dy' | 'circle' | 'start';
export const FIELDS: Field[] = ['width', 'height', 'diameter', 'corner', 'angle', 'x', 'y', 'count', 'columns', 'rows', 'dx', 'dy', 'circle', 'start'];

/** Something the model decided itself. `shape` 0 is the outline, 1 the first cutout; -1: none. */
export interface Assumption {
  label: string;
  reason: string;
  shape: number;
  field: Field | 'none';
}

export interface Plan {
  name: string;
  outline: Shape;
  cutouts: Shape[];
  assumptions: Assumption[];
  /** Things asked for that this form cannot say, in the operator's language. */
  missing: string[];
  /** Sizes read from the photo, each as it is written there; empty without a photo. */
  read: string[];
}

/** What an answer turned out to be. */
export type Answer =
  | { kind: 'plan'; plan: Plan }
  /** A size is missing: a question, with answers to tap if there are obvious ones. */
  | { kind: 'question'; question: string; answers: string[] }
  /** Not usable; `why` goes back to the model for one more try (English, never shown). */
  | { kind: 'bad'; why: string };

const NO_REPEAT: Repeat = { kind: 'none', count: 1, columns: 1, rows: 1, dx: 0, dy: 0, diameter: 0, start: 0, skip: [] };

/** A shape with everything not named left at nothing. */
export function shape(s: Partial<Omit<Shape, 'repeat'>> & { kind: ShapeKind; repeat?: Partial<Repeat> & { kind: RepeatKind } }): Shape {
  return { x: 0, y: 0, width: 0, height: 0, diameter: 0, corner: 0, angle: 0, points: [], ...s, repeat: { ...NO_REPEAT, skip: [], ...s.repeat } };
}

/** The outline (0) or a cutout (from 1). */
export const shapeAt = (p: Plan, i: number): Shape | undefined => (i === 0 ? p.outline : p.cutouts[i - 1]);

export function fieldOf(s: Shape, f: Field): number {
  switch (f) {
    case 'count':
    case 'columns':
    case 'rows':
    case 'dx':
    case 'dy':
    case 'start':
      return s.repeat[f];
    case 'circle':
      return s.repeat.diameter;
    default:
      return s[f];
  }
}

export function setField(s: Shape, f: Field, v: number) {
  switch (f) {
    case 'count':
    case 'columns':
    case 'rows':
    case 'dx':
    case 'dy':
    case 'start':
      s.repeat[f] = v;
      break;
    case 'circle':
      s.repeat.diameter = v;
      break;
    default:
      s[f] = v;
  }
}

/** The fields that say something about this shape. */
export function fieldsOf(s: Shape): Field[] {
  const own: Field[] = s.kind === 'circle' ? ['diameter'] : s.kind === 'polygon' ? [] : ['width', 'height'];
  if (s.kind === 'rect' && s.corner > 0) own.push('corner');
  if (s.kind !== 'circle' && s.angle !== 0) own.push('angle');
  own.push('x', 'y');
  const r = s.repeat;
  if (r.kind === 'row') return [...own, 'count', ...(r.dx ? (['dx'] as const) : []), ...(r.dy ? (['dy'] as const) : [])];
  if (r.kind === 'grid') return [...own, 'columns', 'rows', ...(r.columns > 1 ? (['dx'] as const) : []), ...(r.rows > 1 ? (['dy'] as const) : [])];
  if (r.kind === 'circle') return [...own, 'count', 'circle', 'start'];
  return own;
}

/** Places of a shape, the left-out ones not counted. */
export function places(s: Shape): number {
  const r = s.repeat;
  const all = r.kind === 'none' ? 1 : r.kind === 'grid' ? r.columns * r.rows : r.count;
  return all - r.skip.length;
}

const num = { type: 'number' };
const int = { type: 'integer' };
const str = { type: 'string' };
const object = (properties: Record<string, unknown>) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const list = (items: unknown) => ({ type: 'array', items });
const SHAPE = object({
  kind: { type: 'string', enum: ['rect', 'circle', 'slot', 'polygon'] },
  x: num,
  y: num,
  width: num,
  height: num,
  diameter: num,
  corner: num,
  angle: num,
  points: list(object({ x: num, y: num, r: num })),
  repeat: object({
    kind: { type: 'string', enum: ['none', 'row', 'grid', 'circle'] },
    count: int,
    columns: int,
    rows: int,
    dx: num,
    dy: num,
    diameter: num,
    start: num,
    skip: list(int),
  }),
});

/**
 * The form as JSON schema. Only what every provider takes: all properties required, no
 * alternatives, no number ranges, no references. What is not needed is 0, "" or [].
 */
const FORM = {
  question: str,
  answers: list(str),
  name: str,
  outline: SHAPE,
  cutouts: list(SHAPE),
  assumptions: list(object({ label: str, reason: str, shape: int, field: { type: 'string', enum: [...FIELDS, 'none'] } })),
  missing: list(str),
};
export const SCHEMA = object(FORM);
/** With a photo: what was read from it comes first, before anything is drawn from it. */
export const SCHEMA_PHOTO = object({ read: list(str), ...FORM });

/** Largest size a proposal may have (mm), as the size fields of the sketch. */
const MAX = 5000;
const MAX_SHAPES = 200;
const MAX_POINTS = 100;
/** Most sizes read from a photo. */
const MAX_READ = 100;
/** Most places of one repeat. */
const MAX_PLACES = 1000;

class Bad extends Error {}
const bad = (why: string): never => {
  throw new Bad(why);
};
type Raw = Record<string, unknown>;
const raw = (x: unknown): Raw => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Raw) : {});
const arr = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
/** Text for the screen: one line, not too long. */
const text = (x: unknown, max: number): string => (typeof x === 'string' ? x.replace(/\s+/g, ' ').trim().slice(0, max) : '');

function number(x: unknown, what: string): number {
  if (x === undefined || x === null) return 0;
  if (typeof x !== 'number' || !Number.isFinite(x) || Math.abs(x) > MAX) return bad(`${what} is not a usable number`);
  // Thousandths: more is noise of the model's arithmetic.
  return Math.round(x * 1000) / 1000;
}

function readShape(x: unknown, what: string): Shape {
  const o = raw(x);
  const kind = o.kind as ShapeKind;
  if (!['rect', 'circle', 'slot', 'polygon'].includes(kind)) return bad(`${what} has no known kind`);
  const n = (k: string) => number(o[k], `${what}.${k}`);
  const r = raw(o.repeat);
  const repeat: Repeat = { ...NO_REPEAT, skip: [] };
  if (what !== 'outline' && ['row', 'grid', 'circle'].includes(r.kind as string)) {
    const count = (k: string) => {
      const v = number(r[k], `${what}.repeat.${k}`);
      return Number.isInteger(v) && v >= 1 && v <= MAX_PLACES ? v : bad(`${what}.repeat.${k} must be a whole number from 1`);
    };
    repeat.kind = r.kind as RepeatKind;
    if (repeat.kind === 'grid') {
      repeat.columns = count('columns');
      repeat.rows = count('rows');
    } else repeat.count = count('count');
    const total = repeat.kind === 'grid' ? repeat.columns * repeat.rows : repeat.count;
    if (total > MAX_PLACES) bad(`${what} repeats too often`);
    if (repeat.kind === 'circle') {
      repeat.diameter = number(r.diameter, `${what}.repeat.diameter`);
      repeat.start = ((number(r.start, `${what}.repeat.start`) % 360) + 360) % 360;
      if (repeat.diameter <= 0) bad(`${what}.repeat.diameter must be above 0`);
    } else {
      repeat.dx = number(r.dx, `${what}.repeat.dx`);
      repeat.dy = number(r.dy, `${what}.repeat.dy`);
      const still = repeat.kind === 'row' ? repeat.count > 1 && !repeat.dx && !repeat.dy : (repeat.columns > 1 && !repeat.dx) || (repeat.rows > 1 && !repeat.dy);
      if (still) bad(`${what}.repeat needs a step (dx, dy)`);
    }
    repeat.skip = [...new Set(arr(r.skip).filter((k): k is number => Number.isInteger(k) && (k as number) >= 0 && (k as number) < total))].sort((a, b) => a - b);
    if (repeat.skip.length >= total) bad(`${what}.repeat leaves out every place`);
    if (total === 1) Object.assign(repeat, repeat.kind === 'circle' ? {} : { ...NO_REPEAT, skip: [] });
  }
  const s: Shape = {
    kind,
    x: n('x'),
    y: n('y'),
    width: 0,
    height: 0,
    diameter: 0,
    corner: 0,
    angle: 0,
    points: [],
    repeat,
  };
  if (kind === 'circle') {
    s.diameter = n('diameter');
    if (s.diameter <= 0) bad(`${what}.diameter must be above 0`);
  } else {
    s.angle = n('angle') % 360;
    if (kind === 'polygon') {
      s.points = arr(o.points).map((p, i) => {
        const r = number(raw(p).r, `${what}.points[${i}].r`);
        return { x: number(raw(p).x, `${what}.points[${i}].x`), y: number(raw(p).y, `${what}.points[${i}].y`), r: r < 0 ? SOFT : r };
      });
      if (s.points.length < 3 || s.points.length > MAX_POINTS) bad(`${what} needs 3 to ${MAX_POINTS} points`);
    } else {
      s.width = n('width');
      s.height = n('height');
      if (s.width <= 0 || s.height <= 0) bad(`${what} needs width and height above 0`);
      if (kind === 'rect') {
        s.corner = Math.max(0, n('corner'));
        if (s.corner > Math.min(s.width, s.height) / 2 + 1e-9) bad(`${what}.corner is larger than half the side`);
      }
    }
  }
  return s;
}

/** Reads the answer of a model. Some wrap the JSON in words or a code block: from the first brace to the last. */
export function readAnswer(answer: string): Answer {
  let o: Raw;
  try {
    o = raw(JSON.parse(answer.slice(answer.indexOf('{'), answer.lastIndexOf('}') + 1)));
  } catch {
    return { kind: 'bad', why: 'The answer is not JSON of the form described.' };
  }
  const question = text(o.question, 300);
  if (question) {
    const answers = [...new Set(arr(o.answers).map((a) => text(a, 40)).filter(Boolean))].slice(0, 3);
    return { kind: 'question', question, answers };
  }
  try {
    const cutouts = arr(o.cutouts);
    if (cutouts.length > MAX_SHAPES) bad(`More than ${MAX_SHAPES} cutouts`);
    const plan: Plan = {
      name: text(o.name, 40),
      outline: readShape(o.outline, 'outline'),
      cutouts: cutouts.map((c, i) => readShape(c, `cutouts[${i}]`)),
      assumptions: arr(o.assumptions).flatMap((x) => {
        const a = raw(x);
        const label = text(a.label, 60);
        const field = FIELDS.includes(a.field as Field) ? (a.field as Field) : 'none';
        return label ? [{ label, reason: text(a.reason, 120), shape: Number.isInteger(a.shape) ? (a.shape as number) : -1, field }] : [];
      }),
      missing: arr(o.missing).map((x) => text(x, 120)).filter(Boolean).slice(0, 10),
      read: [...new Set(arr(o.read).map((x) => text(typeof x === 'number' ? String(x) : x, 40)).filter((x) => /\d/.test(x)))].slice(0, MAX_READ),
    };
    settle(plan);
    return { kind: 'plan', plan };
  } catch (e) {
    if (e instanceof Bad) return { kind: 'bad', why: `${e.message}.` };
    throw e;
  }
}

/** The box of a shape around (0, 0), turned as it is. */
export function boxOf(s: Shape): { minX: number; minY: number; maxX: number; maxY: number } {
  if (s.kind === 'circle') return { minX: -s.diameter / 2, minY: -s.diameter / 2, maxX: s.diameter / 2, maxY: s.diameter / 2 };
  const t = (s.angle * Math.PI) / 180;
  const [c, d] = [Math.cos(t), Math.sin(t)];
  const w = s.width / 2;
  const h = s.height / 2;
  const ps = s.kind === 'polygon' ? s.points : [{ x: -w, y: -h }, { x: w, y: -h }, { x: w, y: h }, { x: -w, y: h }];
  const xs = ps.map((p) => p.x * c - p.y * d);
  const ys = ps.map((p) => p.x * d + p.y * c);
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}

/**
 * A drawn shape rather than a measured one (an animal, a letter): a polygon with soft corners, or
 * with many corners and most of its sides lean. Its lengths and angles say nothing to anybody: it
 * is drawn as a free contour, and looked at as a whole.
 */
export function isFree(s: Shape): boolean {
  if (s.kind !== 'polygon') return false;
  if (s.points.some((p) => p.r === SOFT)) return true;
  if (s.points.length <= 8) return false;
  const lean = s.points.filter((p, i) => {
    const q = s.points[(i + 1) % s.points.length]!;
    return Math.abs(p.x - q.x) > 1e-6 && Math.abs(p.y - q.y) > 1e-6;
  });
  return lean.length > s.points.length / 3;
}

/**
 * Puts the outline where the form says it lies, whatever the model wrote for it: a round one
 * around the origin, any other with its box in the corner. The cutouts are given from there.
 */
export function settle(p: Plan) {
  const o = p.outline;
  if (o.kind === 'polygon') {
    // Its points may start anywhere, and cutouts were placed in the same numbers.
    const b = boxOf(o);
    const [dx, dy] = [o.x + b.minX, o.y + b.minY];
    for (const c of p.cutouts) {
      c.x -= dx;
      c.y -= dy;
    }
    o.x = -b.minX;
    o.y = -b.minY;
  } else if (o.kind === 'circle') o.x = o.y = 0;
  else {
    const b = boxOf(o);
    o.x = -b.minX;
    o.y = -b.minY;
  }
}

/** Width, height and area of one shape, its rounded corners taken off. */
export function sizeOf(s: Shape): { w: number; h: number; area: number } {
  const b = boxOf(s);
  const [w, h] = [b.maxX - b.minX, b.maxY - b.minY];
  if (s.kind === 'circle') return { w, h, area: (Math.PI * s.diameter ** 2) / 4 };
  const r = s.kind === 'slot' ? Math.min(s.width, s.height) / 2 : s.corner;
  if (s.kind !== 'polygon') return { w, h, area: s.width * s.height - (4 - Math.PI) * r * r };
  let area = 0;
  let cut = 0;
  const ps = s.points;
  const sign = Math.sign(ps.reduce((a, p, i) => a + p.x * ps[(i + 1) % ps.length]!.y - ps[(i + 1) % ps.length]!.x * p.y, 0));
  const rounds = roundings((i) => ps[i]!, { v: ps.map((_, i) => i), r: ps.map((p) => (p.r === SOFT ? 'soft' : p.r)), b: ps.map(() => 0) });
  ps.forEach((p, i) => {
    const q = ps[(i + 1) % ps.length]!;
    area += (p.x * q.y - q.x * p.y) / 2;
    const { r, turn } = rounds[i]!;
    // Between the corner and its arc; added at an inner corner.
    if (r) cut += Math.sign(turn) * sign * r * r * (Math.tan(Math.abs(turn) / 2) - Math.abs(turn) / 2);
  });
  return { w, h, area: Math.abs(area) - cut };
}
