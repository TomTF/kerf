/**
 * Draws a part from its triangles, without a graphics card: for each pixel the nearest face, its
 * light and its number, so a tap finds the face. Parallel like a drawing, not in perspective.
 */
import type { PartMesh } from '../cam/types';

export type V3 = [number, number, number];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** From where the part is seen: round it, and up (radians). */
export interface Eye {
  round: number;
  up: number;
}
interface Axes {
  n: V3;
  u: V3;
  v: V3;
}

/** `n` towards the eye, `u` to the right, `v` up; the same as `View::facing` in kerf-cam. */
export function axes({ round, up }: Eye): Axes {
  const n: V3 = [Math.cos(up) * Math.sin(round), -Math.cos(up) * Math.cos(round), Math.sin(up)];
  const u: V3 = [Math.cos(round), Math.sin(round), 0];
  return { n, u, v: cross(n, u) };
}

/** Straight onto one side, as the outlines are seen. */
export const STRAIGHT: Record<string, Eye> = { 'view:top': { round: 0, up: Math.PI / 2 }, 'view:front': { round: 0, up: 0 }, 'view:side': { round: Math.PI / 2, up: 0 } };

/** From the front, a little from the right and above, or from that corner from which a face looking to `n` is seen. */
export function corner(n?: V3 | null): Eye {
  const away = (c: number | undefined, sign: number) => ((c ?? 0) * sign < -0.3 ? -1 : 1);
  const [x, y, z] = [0.62 * away(n?.[0], 1), -away(n?.[1], -1), 0.78 * away(n?.[2], 1)];
  return { round: Math.atan2(x, -y), up: Math.atan2(z, Math.hypot(x, y)) };
}

interface Solid {
  points: Float64Array;
  /** At each corner of a triangle, smooth within its face. */
  normals: Float32Array;
  face: number[];
  /** From its middle to the farthest point. */
  reach: number;
}
const solids = new WeakMap<PartMesh, Solid>();

function solidOf(mesh: PartMesh): Solid {
  const known = solids.get(mesh);
  if (known) return known;
  const points = Float64Array.from(mesh.points);
  const at = (i: number): V3 => [points[i]!, points[i + 1]!, points[i + 2]!];
  const lo: V3 = [Infinity, Infinity, Infinity];
  const hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < points.length; i++) {
    lo[i % 3] = Math.min(lo[i % 3]!, points[i]!);
    hi[i % 3] = Math.max(hi[i % 3]!, points[i]!);
  }
  const middle: V3 = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
  const sums = new Map<string, V3>();
  const key = (t: number, i: number) => `${mesh.face[t]}|${Math.round(points[i]! * 100)}|${Math.round(points[i + 1]! * 100)}|${Math.round(points[i + 2]! * 100)}`;
  const turns = mesh.face.map((_, t) => {
    const [a, b, c] = [at(t * 9), at(t * 9 + 3), at(t * 9 + 6)];
    // As long as the triangle is large, so slivers count little.
    return cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]);
  });
  turns.forEach((n, t) => {
    for (let k = 0; k < 3; k++) {
      const id = key(t, t * 9 + k * 3);
      const s = sums.get(id);
      if (s) for (let c = 0; c < 3; c++) s[c]! += n[c]!;
      else sums.set(id, [...n]);
    }
  });
  const normals = new Float32Array(points.length);
  turns.forEach((_, t) => {
    for (let k = 0; k < 3; k++) normals.set(unit(sums.get(key(t, t * 9 + k * 3))!), t * 9 + k * 3);
  });
  let reach = 0;
  for (let i = 0; i < points.length; i += 3) reach = Math.max(reach, Math.hypot(points[i]! - middle[0], points[i + 1]! - middle[1], points[i + 2]! - middle[2]));
  const s = { points, normals, face: mesh.face, reach };
  solids.set(mesh, s);
  return s;
}

/** Where a face looks: outward, from its first triangle. */
export function normalOf(mesh: PartMesh, id: string): V3 | null {
  const t = mesh.face.indexOf(mesh.faces.indexOf(id));
  if (t < 0) return null;
  const { normals } = solidOf(mesh);
  return [normals[t * 9]!, normals[t * 9 + 1]!, normals[t * 9 + 2]!];
}

/** Whether two faces are the two sides of one plate as thick as `thickness`: cut both, and it is there twice. */
export function samePlate(mesh: PartMesh, a: string, b: string, thickness: number | null): boolean {
  const [n, o] = [normalOf(mesh, a), normalOf(mesh, b)];
  if (thickness === null || !n || !o || dot(n, o) > -0.999) return false;
  const height = (id: string) => {
    const t = mesh.face.indexOf(mesh.faces.indexOf(id)) * 9;
    return dot(n, [mesh.points[t]!, mesh.points[t + 1]!, mesh.points[t + 2]!]);
  };
  return Math.abs(height(a) - height(b) - thickness) < 0.05;
}

export interface Seen {
  w: number;
  h: number;
  /** Which face, -1 beside the part. */
  face: Int32Array;
  depth: Float32Array;
  /** Where the surface looks, three numbers a pixel. */
  normal: Float32Array;
  /** Pixels a mm, and the pixel of the left bottom corner of the box around it. */
  scale: number;
  left: number;
  bottom: number;
}

/** `steady`: about the same size however it is turned; else as large as it fits now. */
export function see(mesh: PartMesh, eye: Eye, w: number, h: number, pad: number, steady = false): Seen {
  const { points, normals, face, reach } = solidOf(mesh);
  const { n, u, v } = axes(eye);
  const count = points.length / 3;
  const flat = new Float64Array(points.length);
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < count; i++) {
    const p: V3 = [points[i * 3]!, points[i * 3 + 1]!, points[i * 3 + 2]!];
    const [x, y] = [dot(p, u), dot(p, v)];
    flat[i * 3] = x;
    flat[i * 3 + 1] = y;
    flat[i * 3 + 2] = dot(p, n);
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  const out: Seen = { w, h, face: new Int32Array(w * h).fill(-1), depth: new Float32Array(w * h).fill(-Infinity), normal: new Float32Array(w * h * 3), scale: 1, left: 0, bottom: 0 };
  if (!count) return out;
  const [mx, my] = [(x0 + x1) / 2, (y0 + y1) / 2];
  const [iw, ih] = [w - 2 * pad, h - 2 * pad];
  const fits = Math.min(iw / (x1 - x0 || 1), ih / (y1 - y0 || 1));
  const k = steady ? Math.min(fits, (1.3 * Math.min(iw, ih)) / (2 * reach || 1)) : fits;
  out.scale = k;
  out.left = w / 2 + (x0 - mx) * k;
  out.bottom = h / 2 - (y0 - my) * k;
  for (let i = 0; i < count; i++) {
    flat[i * 3] = w / 2 + (flat[i * 3]! - mx) * k;
    flat[i * 3 + 1] = h / 2 - (flat[i * 3 + 1]! - my) * k;
  }
  for (let t = 0; t < face.length; t++) {
    const i = t * 9;
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = flat.subarray(i, i + 9) as unknown as number[] & { length: 9 };
    const area = (bx! - ax!) * (cy! - ay!) - (by! - ay!) * (cx! - ax!);
    if (Math.abs(area) < 1e-9) continue;
    const xa = Math.max(0, Math.ceil(Math.min(ax!, bx!, cx!) - 0.5));
    const xz = Math.min(w - 1, Math.floor(Math.max(ax!, bx!, cx!) - 0.5));
    const ya = Math.max(0, Math.ceil(Math.min(ay!, by!, cy!) - 0.5));
    const yz = Math.min(h - 1, Math.floor(Math.max(ay!, by!, cy!) - 0.5));
    for (let y = ya; y <= yz; y++) {
      const py = y + 0.5;
      for (let x = xa; x <= xz; x++) {
        const px = x + 0.5;
        const q = ((px - ax!) * (cy! - ay!) - (py - ay!) * (cx! - ax!)) / area;
        const r = ((bx! - ax!) * (py - ay!) - (by! - ay!) * (px - ax!)) / area;
        if (q < 0 || r < 0 || q + r > 1) continue;
        const p = 1 - q - r;
        const z = p * az! + q * bz! + r * cz!;
        const at = y * w + x;
        if (z <= out.depth[at]!) continue;
        out.depth[at] = z;
        out.face[at] = face[t]!;
        for (let c = 0; c < 3; c++) out.normal[at * 3 + c] = p * normals[i + c]! + q * normals[i + 3 + c]! + r * normals[i + 6 + c]!;
      }
    }
  }
  return out;
}

export type Rgb = [number, number, number];
export interface Colours {
  lit: Rgb;
  shade: Rgb;
  edge: Rgb;
  chosen: Rgb;
}
/** From `a` to `b` by `k`. */
export const mix = (a: Rgb, b: Rgb, k: number) => a.map((q, i) => q + (b[i]! - q) * k) as Rgb;
/** `#rrggbb`, as the themes write it. */
export const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.trim().slice(i, i + 2), 16) || 0) as Rgb;

/** The picture as RGBA; `chosen` are numbers of faces. */
export function paint(s: Seen, eye: Eye, c: Colours, chosen: ReadonlySet<number>): Uint8ClampedArray<ArrayBuffer> {
  const { n, u, v } = axes(eye);
  // The light goes along with the eye, from above left.
  const light = unit([0, 1, 2].map((i) => 0.8 * v[i]! + 0.55 * n[i]! - 0.3 * u[i]!) as V3);
  const out = new Uint8ClampedArray(s.w * s.h * 4);
  /** Two faces that go over into each other show no edge. */
  const edge = (a: number, b: number) => {
    if (s.face[a] === s.face[b]) return false;
    if (s.face[a]! < 0 || s.face[b]! < 0) return true;
    const same = s.normal[a * 3]! * s.normal[b * 3]! + s.normal[a * 3 + 1]! * s.normal[b * 3 + 1]! + s.normal[a * 3 + 2]! * s.normal[b * 3 + 2]!;
    return same < 0.97 || Math.abs(s.depth[a]! - s.depth[b]!) * s.scale > 4;
  };
  for (let y = 0; y < s.h; y++) {
    for (let x = 0; x < s.w; x++) {
      const at = y * s.w + x;
      const f = s.face[at]!;
      const rim = (x + 1 < s.w && edge(at, at + 1)) || (y + 1 < s.h && edge(at, at + s.w)) || (x > 0 && edge(at, at - 1)) || (y > 0 && edge(at, at - s.w));
      if (f < 0 && !rim) continue;
      let colour = c.edge;
      if (!rim) {
        const bright = 0.5 + 0.5 * (s.normal[at * 3]! * light[0] + s.normal[at * 3 + 1]! * light[1] + s.normal[at * 3 + 2]! * light[2]);
                colour = chosen.has(f) ? mix(mix(c.chosen, c.edge, 0.3), c.chosen, bright) : mix(c.shade, c.lit, bright);
      }
      out.set(colour, at * 4);
      out[at * 4 + 3] = 255;
    }
  }
  return out;
}
