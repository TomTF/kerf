/**
 * Part Studios for the stand-in (mock.ts) and the tests, written the way Onshape's published
 * interface describes its answers: metres, faces with loops, edges with curve and points, the same
 * faces as triangles, sketches as curves. Made up here; nothing of a real document.
 */
type P = [number, number];
type V = [number, number, number];
type Edge = { line: [P, P] } | { arc: { at: P; r: number; from: number; to: number } };
type Hole = [x: number, y: number, d: number];
/** An outline drawn flat and pulled `h` mm along `n`. */
interface Pull {
  outer: Edge[];
  holes?: Edge[][];
  h: number;
  /** Where its corner lies in space, and which way it is drawn there. */
  at?: V;
  way?: { u: V; v: V; n: V };
  /** It stands on another one: no face at its foot. */
  stands?: boolean;
}

const TAU = Math.PI * 2;
/** Drawn on the wall behind, pulled to the front; drawn from the right, pulled there. */
const FRONT = { u: [1, 0, 0] as V, v: [0, 0, 1] as V, n: [0, -1, 0] as V };
const RIGHT = { u: [0, 1, 0] as V, v: [0, 0, 1] as V, n: [1, 0, 0] as V };
const FLAT = { u: [1, 0, 0] as V, v: [0, 1, 0] as V, n: [0, 0, 1] as V };

const poly = (p: P[]): Edge[] => p.map((a, i) => ({ line: [a, p[(i + 1) % p.length]!] }));
const circle = ([x, y, d]: Hole): Edge[] => [{ arc: { at: [x, y], r: d / 2, from: 0, to: TAU } }];
/** A rectangle, with round corners from `r` on. */
function rect(w: number, h: number, r = 0, x = 0, y = 0): Edge[] {
  const [X, Y] = [x + w, y + h];
  if (!r) return poly([[x, y], [X, y], [X, Y], [x, Y]]);
  const corner = (cx: number, cy: number, k: number): Edge => ({ arc: { at: [cx, cy], r, from: (k * TAU) / 4, to: ((k + 1) * TAU) / 4 } });
  return [
    { line: [[x + r, y], [X - r, y]] }, corner(X - r, y + r, 3), { line: [[X, y + r], [X, Y - r]] }, corner(X - r, Y - r, 0),
    { line: [[X - r, Y], [x + r, Y]] }, corner(x + r, Y - r, 1), { line: [[x, Y - r], [x, y + r]] }, corner(x + r, y + r, 2),
  ];
}

function on(e: Edge, k: number): P {
  if ('line' in e) return [e.line[0][0] + (e.line[1][0] - e.line[0][0]) * k, e.line[0][1] + (e.line[1][1] - e.line[0][1]) * k];
  const w = e.arc.from + (e.arc.to - e.arc.from) * k;
  return [e.arc.at[0] + e.arc.r * Math.cos(w), e.arc.at[1] + e.arc.r * Math.sin(w)];
}
/** Its points, the last one left to the next edge. */
function points(e: Edge): P[] {
  const n = 'line' in e ? 1 : Math.ceil((e.arc.to - e.arc.from) / (TAU / 40) - 1e-6);
  return Array.from({ length: n }, (_, i) => on(e, i / n));
}

/** Between all heights of the corners the area falls apart into strips, each two triangles. */
function fill(rings: P[][]): [P, P, P][] {
  const ys = [...new Set(rings.flat().map((p) => Math.round(p[1] * 1e6) / 1e6))].sort((a, b) => a - b);
  const out: [P, P, P][] = [];
  for (let i = 0; i + 1 < ys.length; i++) {
    const [lo, hi] = [ys[i]!, ys[i + 1]!];
    const mid = (lo + hi) / 2;
    const sides = rings
      .flatMap((r) => r.map((a, k) => [a, r[(k + 1) % r.length]!] as const))
      .filter(([a, b]) => a[1] < mid !== b[1] < mid)
      .map(([a, b]) => [lo, hi].map((y) => a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1])) as P)
      .sort((a, b) => a[0] + a[1] - b[0] - b[1]);
    for (let k = 0; k + 1 < sides.length; k += 2) {
      const [l, r] = [sides[k]!, sides[k + 1]!];
      out.push([[l[0], lo], [r[0], lo], [r[1], hi]], [[l[0], lo], [r[1], hi], [l[1], hi]]);
    }
  }
  return out;
}

const json = (p: V) => ({ x: p[0] / 1000, y: p[1] / 1000, z: p[2] / 1000 });

/** The body of one or more pulled outlines, as "body details" and as "tessellated faces". */
function body(id: string, pulls: Pull[]) {
  const edges: unknown[] = [];
  const faces: unknown[] = [];
  const mesh: unknown[] = [];
  const edge = (curve: object, at: (k: number) => V, length: number) => {
    edges.push({ id: `J${edges.length}`, curve, geometry: { startPoint: json(at(0)), quarterPoint: json(at(0.25)), midPoint: json(at(0.5)), endPoint: json(at(1)), length: length / 1000 } });
    return `J${edges.length - 1}`;
  };
  const straight = (a: V, z: V) => edge({ type: 'LINE', origin: json(a) }, (k) => [0, 1, 2].map((i) => a[i]! + (z[i]! - a[i]!) * k) as V, Math.hypot(z[0] - a[0], z[1] - a[1], z[2] - a[2]));
  const loop = (ids: string[], isOuter: boolean) => ({ coedges: ids.map((edgeId) => ({ edgeId, orientation: true })), isOuter, isInner: !isOuter });
  const face = (surface: object, area: number, loops: unknown[], tris: V[][]) => {
    const name = `F${faces.length}`;
    faces.push({ id: name, area: area / 1e6, surface, loops });
    mesh.push({ id: name, facets: tris.map((t) => ({ vertices: t.map(json) })) });
  };
  for (const { outer, holes = [], h, at = [0, 0, 0], way = FLAT, stands } of pulls) {
    const place = ([x, y]: P, z: number) => [0, 1, 2].map((i) => at[i]! + way.u[i]! * x + way.v[i]! * y + way.n[i]! * z) as V;
    const dir = (x: number, y: number, z = 0) => ({ x: way.u[0] * x + way.v[0] * y + way.n[0] * z, y: way.u[1] * x + way.v[1] * y + way.n[1] * z, z: way.u[2] * x + way.v[2] * y + way.n[2] * z });
    const ends = [outer, ...holes].map((ring, hole) => {
      const rims = [0, h].map((z) =>
        ring.map((e) => {
          if ('line' in e) return straight(place(e.line[0], z), place(e.line[1], z));
          const { at: c, r, from, to } = e.arc;
          return edge({ type: 'CIRCLE', origin: json(place(c, z)), radius: r / 1000, normal: dir(0, 0, 1) }, (k) => place(on(e, k), z), r * (to - from));
        }),
      );
      const whole = ring.length === 1;
      const posts = whole ? [] : ring.map((e) => straight(place(on(e, 0), 0), place(on(e, 0), h)));
      ring.forEach((e, i) => {
        const next = (i + 1) % ring.length;
        const p = [...points(e), on(e, 1)];
        const tris = p.slice(1).flatMap((b, k) => {
          const [l, r] = hole ? [b, p[k]!] : [p[k]!, b];
          return [[place(l, 0), place(r, 0), place(r, h)], [place(l, 0), place(r, h), place(l, h)]];
        });
        const loops = whole ? rims.map((rim, k) => loop(rim, !k)) : [loop([rims[0]![i]!, posts[next]!, rims[1]![i]!, posts[i]!], true)];
        if ('line' in e) {
          const [a, z] = e.line;
          const l = Math.hypot(z[0] - a[0], z[1] - a[1]) * (hole ? -1 : 1);
          face({ type: 'PLANE', origin: json(place(a, 0)), normal: dir((z[1] - a[1]) / l, (a[0] - z[0]) / l) }, Math.abs(l) * h, loops, tris);
        } else face({ type: 'CYLINDER' }, e.arc.r * (e.arc.to - e.arc.from) * h, loops, tris);
      });
      return rims;
    });
    const tris = fill([outer, ...holes].map((r) => r.flatMap(points)));
    const area = tris.reduce((s, [a, b, c]) => s + ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2, 0);
    for (const top of [0, 1]) {
      if (stands && !top) continue;
      const loops = ends.map((rims, i) => loop(rims[top]!, !i));
      face({ type: 'PLANE', origin: json(place([0, 0], top * h)), normal: dir(0, 0, top ? 1 : -1) }, area, loops, tris.map(([a, b, c]) => (top ? [a, b, c] : [a, c, b]).map((p) => place(p, top * h))));
    }
  }
  return { details: { id, type: 'SOLID', edges, faces }, mesh: { id, faces: mesh } };
}

interface Made {
  name: string;
  pulls: Pull[];
  /** The flat pattern of a bent sheet. */
  pattern?: Pull;
}
/** What Onshape answers about a Part Studio with these parts. */
function studio(parts: Made[]) {
  const id = (i: number) => `J${String.fromCharCode(65 + i)}D`;
  const flat = (i: number) => `J${String.fromCharCode(65 + i)}F`;
  const listed = (partId: string, name: string) => ({ partId, name, bodyType: 'solid', isFlattenedBody: false });
  const made = parts.map((p, i) => body(id(i), p.pulls));
  const patterns = parts.flatMap((p, i) => (p.pattern ? [body(flat(i), [p.pattern]).details] : []));
  return {
    parts: parts.flatMap((p, i) => [listed(id(i), p.name), ...(p.pattern ? [{ ...listed(flat(i), p.name), isFlattenedBody: true, unflattenedPartId: id(i) }] : [])]),
    bodies: { bodies: made.map((b) => b.details) },
    flat: patterns.length ? { bodies: patterns } : null,
    mesh: made.map((b) => b.mesh),
  };
}
const plate = (name: string, h: number, outer: Edge[], holes: Hole[] = []): Made => ({ name, pulls: [{ outer, holes: holes.map(circle), h }] });

const GROUND = plate('Grundplatte', 3, rect(220, 140, 12), [[20, 20, 9], [200, 20, 9], [200, 120, 9], [20, 120, 9], [110, 70, 60]]);
const BRACKET: Made = {
  name: 'Winkel',
  pulls: [{ outer: poly([[0, 0], [60, 0], [60, 3], [3, 3], [3, 62], [0, 62]]), h: 70, at: [0, 70, 0], way: FRONT }],
  pattern: { outer: rect(130, 70, 6), holes: [circle([20, 35, 9]), circle([110, 35, 9])], h: 3 },
};
const CONSOLE: Made = {
  name: 'Konsole',
  pulls: [
    { outer: rect(160, 100, 10), holes: ([[18, 18, 11], [142, 18, 11], [18, 50, 11], [142, 50, 11]] as Hole[]).map(circle), h: 10 },
    { outer: poly([[0, 0], [160, 0], [160, 40], [105, 105], [55, 105], [0, 40]]), holes: [circle([80, 72, 34])], h: 10, at: [0, 110, 0], way: FRONT },
  ],
};
const BEARING: Made = {
  name: 'Lagerbock',
  pulls: [
    { outer: rect(150, 90, 14), holes: ([[18, 18, 11], [132, 18, 11], [18, 72, 11], [132, 72, 11], [75, 45, 34]] as Hole[]).map(circle), h: 14 },
    { outer: circle([75, 45, 64]), holes: [circle([75, 45, 34])], h: 42, at: [0, 0, 14], stands: true },
  ],
};
const TUBE: Made = { name: 'Rohr 60 × 60', pulls: [{ outer: rect(60, 60, 6), holes: [rect(52, 52, 2, 4, 4)], h: 210, way: RIGHT }] };
const SHAFT: Made = {
  name: 'Welle',
  pulls: [
    { outer: circle([20, 20, 40]), h: 210, way: RIGHT },
    { outer: circle([20, 20, 24]), h: 70, at: [210, 0, 0], way: RIGHT, stands: true },
  ],
};
const box = (x: number, y: number, z: number, w: number, d: number, h: number): Pull => ({ outer: rect(w, d), h, at: [x, y, z] });
const TABLE: Made = { name: 'Gestell', pulls: [...[0, 276].flatMap((x) => [0, 176].map((y) => box(x, y, 0, 24, 24, 110))), { outer: rect(320, 220, 8), h: 8, at: [-10, -10, 110] }] };
const GATE: Made = { name: 'Rahmen', pulls: [box(0, 0, 0, 30, 30, 300), box(250, 0, 0, 30, 30, 300), box(30, 0, 270, 220, 30, 30), ...[50, 90, 130, 170, 210].map((x) => box(x, 8, 15, 14, 14, 255))] };
const DRIVE: Made = {
  name: 'Antrieb',
  pulls: [
    { outer: rect(120, 120, 10), h: 8 },
    { outer: rect(84, 84, 8, 18, 18), h: 10, at: [0, 0, 8], stands: true },
    { outer: circle([60, 60, 40]), h: 30, at: [0, 0, 18], stands: true },
    { outer: circle([60, 60, 14]), h: 40, at: [0, 0, 48], stands: true },
  ],
};

/** A sketch as curves; lines need not close. */
const sketch = (featureId: string, name: string, edges: Edge[]) => {
  const m = ([x, y]: P) => [x / 1000, y / 1000];
  return {
    featureId,
    sketch: name,
    geomEntities: edges.map((e) => {
      if ('line' in e) return { entityType: 'lineSegment', startPoint: m(e.line[0]), endPoint: m(e.line[1]) };
      const { at, r, from, to } = e.arc;
      if (to - from > TAU - 1e-9) return { entityType: 'circle', center: m(at), radius: r / 1000 };
      return { entityType: 'arc', center: m(at), radius: r / 1000, startPoint: m(on(e, 0)), endPoint: m(on(e, 1)) };
    }),
  };
};
const HALF = TAU / 2;
const SKETCHES = {
  sketches: [
    sketch('SA', 'Dichtung', [...rect(160, 100, 20), ...circle([80, 50, 60]), ...circle([18, 18, 8]), ...circle([142, 18, 8]), ...circle([142, 82, 8]), ...circle([18, 82, 8])]),
    sketch('SB', 'Langloch-Lasche', [
      { arc: { at: [25, 25], r: 25, from: HALF / 2, to: HALF * 1.5 } }, { line: [[25, 0], [115, 0]] }, { arc: { at: [115, 25], r: 25, from: -HALF / 2, to: HALF / 2 } }, { line: [[115, 50], [25, 50]] },
      { arc: { at: [40, 25], r: 8, from: HALF / 2, to: HALF * 1.5 } }, { line: [[40, 17], [100, 17]] }, { arc: { at: [100, 25], r: 8, from: -HALF / 2, to: HALF / 2 } }, { line: [[100, 33], [40, 33]] },
    ]),
    // Two ends that do not meet.
    sketch('SC', 'Schablone', [{ line: [[0, 0], [120, 0]] }, { line: [[120, 0], [120, 60]] }, { line: [[120, 60], [60, 95]] }, { line: [[59.4, 95], [0, 60]] }, { line: [[0, 60], [0, 0]] }]),
  ],
};

/** `cover`: the part of the picture. */
export interface Sample {
  studio: ReturnType<typeof studio>;
  sketches: unknown;
  cover: number;
}
const sample = (parts: Made[], cover = 0, sketches: unknown = { sketches: [] }): Sample => ({ studio: studio(parts), sketches, cover });

/** Flat parts of two thicknesses, a bent sheet, and four parts of which a face or an outline is cut. */
export const HOLDER = sample(
  [
    GROUND,
    plate('Lasche', 3, poly([[0, 0], [90, 0], [90, 30], [55, 80], [35, 80], [0, 30]]), [[45, 60, 12], [20, 15, 7], [70, 15, 7]]),
    BRACKET,
    plate('Rippe', 5, poly([[0, 0], [110, 0], [110, 15], [15, 90], [0, 90]])),
    CONSOLE,
    BEARING,
    TUBE,
    SHAFT,
  ],
  4,
  SKETCHES,
);
/** One plate. */
export const COVER = sample([plate('Deckel', 5, rect(160, 160, 20), [[80, 80, 90]])]);
export const ROUND = sample([SHAFT]);
export const FRAME = sample([TABLE]);
export const DOOR = sample([GATE]);
export const MOTION = sample([DRIVE, SHAFT]);
export const CLAMP = sample([BEARING]);
export const ROOF = sample([TUBE, BRACKET]);
export const SHELF = sample([CONSOLE]);
export const MOTOR = sample([GROUND]);
export const EMPTY = sample([]);
