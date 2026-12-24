/**
 * Part Studios for the stand-in (mock.ts) and the tests, written the way Onshape's published
 * interface describes its answers: metres, faces with loops, edges with curve and points.
 * Made up here; nothing of a real document.
 */
type P = [number, number];
type Edge = { line: [P, P] } | { arc: { at: P; r: number; from: number; to: number } };
interface Plate {
  id: string;
  name: string;
  t: number;
  outer: Edge[];
  holes?: [x: number, y: number, d: number][];
}

const TAU = Math.PI * 2;

/** A rectangle, with round corners from `r` on. */
function rect(w: number, h: number, r = 0): Edge[] {
  if (!r) return ([[0, 0, w, 0], [w, 0, w, h], [w, h, 0, h], [0, h, 0, 0]] as const).map(([a, b, c, d]) => ({ line: [[a, b], [c, d]] }));
  const q = TAU / 4;
  const corner = (x: number, y: number, k: number): Edge => ({ arc: { at: [x, y], r, from: k * q, to: (k + 1) * q } });
  return [
    { line: [[r, 0], [w - r, 0]] }, corner(w - r, r, 3), { line: [[w, r], [w, h - r]] }, corner(w - r, h - r, 0),
    { line: [[w - r, h], [r, h]] }, corner(r, h - r, 1), { line: [[0, h - r], [0, r]] }, corner(r, r, 2),
  ];
}

const poly = (p: P[]): Edge[] => p.map((a, i) => ({ line: [a, p[(i + 1) % p.length]!] }));

const v = (x: number, y: number, z: number) => ({ x: x / 1000, y: y / 1000, z: z / 1000 });

class Body {
  edges: unknown[] = [];
  faces: unknown[] = [];

  edge(e: Edge, z: number): string {
    const id = `J${this.edges.length}`;
    const at = (k: number): P => {
      if ('line' in e) return [e.line[0][0] + (e.line[1][0] - e.line[0][0]) * k, e.line[0][1] + (e.line[1][1] - e.line[0][1]) * k];
      const w = e.arc.from + (e.arc.to - e.arc.from) * k;
      return [e.arc.at[0] + e.arc.r * Math.cos(w), e.arc.at[1] + e.arc.r * Math.sin(w)];
    };
    const length = 'line' in e ? Math.hypot(at(1)[0] - at(0)[0], at(1)[1] - at(0)[1]) : e.arc.r * Math.abs(e.arc.to - e.arc.from);
    const p = (k: number) => v(...at(k), z);
    this.edges.push({
      id,
      curve: 'line' in e ? { type: 'LINE', origin: p(0) } : { type: 'CIRCLE', origin: v(...e.arc.at, z), radius: e.arc.r / 1000, normal: { x: 0, y: 0, z: 1 } },
      geometry: { startPoint: p(0), quarterPoint: p(0.25), midPoint: p(0.5), endPoint: p(1), length: length / 1000 },
    });
    return id;
  }

  /** The same outlines at both heights, a flat face on each. */
  plate(x: Plate): this {
    for (const z of [0, x.t]) {
      const loop = (ring: Edge[], isOuter: boolean) => ({ coedges: ring.map((e) => ({ edgeId: this.edge(e, z), orientation: true })), isOuter, isInner: !isOuter });
      const rings = (x.holes ?? []).map(([cx, cy, d]) => loop([{ arc: { at: [cx, cy], r: d / 2, from: 0, to: TAU } }], false));
      this.faces.push({ id: `F${this.faces.length}`, area: 0.01, surface: { type: 'PLANE', origin: v(0, 0, z), normal: { x: 0, y: 0, z: z ? 1 : -1 } }, loops: [loop(x.outer, true), ...rings] });
    }
    return this;
  }

  json(id: string) {
    return { id, type: 'SOLID', edges: this.edges, faces: this.faces };
  }
}

/** Nothing flat about it: a round bar twice as thick at one end. */
function shaft() {
  const b = new Body();
  const ring = (d: number): Edge[] => [{ arc: { at: [0, 0], r: d / 2, from: 0, to: TAU } }];
  const face = (d: number[], z: number) =>
    b.faces.push({ id: `F${z}`, area: 0.001, surface: { type: 'PLANE', origin: v(0, 0, z), normal: { x: 0, y: 0, z: z ? 1 : -1 } }, loops: d.map((x, i) => ({ coedges: [{ edgeId: b.edge(ring(x)[0]!, z), orientation: true }], isOuter: !i, isInner: !!i })) });
  face([40], 0);
  face([40, 20], 30);
  face([20], 150);
  return b.json('JSD');
}

const plates: Plate[] = [
  { id: 'JHD', name: 'Grundplatte', t: 3, outer: rect(220, 140, 12), holes: [[20, 20, 9], [200, 20, 9], [200, 120, 9], [20, 120, 9], [110, 70, 60]] },
  { id: 'JKD', name: 'Lasche', t: 3, outer: poly([[0, 0], [90, 0], [90, 30], [55, 80], [35, 80], [0, 30]]), holes: [[45, 60, 12], [20, 15, 7], [70, 15, 7]] },
  { id: 'JND', name: 'Rippe', t: 5, outer: poly([[0, 0], [110, 0], [110, 15], [15, 90], [0, 90]]) },
];
const bracket: Plate = { id: 'JQF', name: 'Winkel', t: 3, outer: rect(130, 60, 6), holes: [[20, 30, 9], [110, 30, 9]] };

const part = (id: string, name: string) => ({ partId: id, name, bodyType: 'solid', isFlattenedBody: false });

/** Three plates of two thicknesses, a bent sheet with its flat pattern, and a shaft. */
export const HOLDER = {
  parts: [...plates.map((p) => part(p.id, p.name)), part('JQD', 'Winkel'), { ...part('JQF', 'Winkel'), isFlattenedBody: true, unflattenedPartId: 'JQD' }, part('JSD', 'Welle')],
  bodies: { bodies: [...plates.map((p) => new Body().plate(p).json(p.id)), new Body().plate({ ...bracket, outer: rect(70, 60) }).json('JQD'), shaft()] },
  flat: { bodies: [new Body().plate(bracket).json('JQF')] },
};
/** One plate. */
export const COVER = { parts: [part('JHD', 'Deckel')], bodies: { bodies: [new Body().plate({ id: 'JHD', name: 'Deckel', t: 5, outer: rect(160, 160, 20), holes: [[80, 80, 90]] }).json('JHD')] }, flat: null };
/** Nothing to cut. */
export const SHAFT = { parts: [part('JSD', 'Welle')], bodies: { bodies: [shaft()] }, flat: null };
