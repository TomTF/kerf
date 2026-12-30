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

/** How far its corners are from its middle (mm). */
export const reachOf = (mesh: PartMesh): number => solidOf(mesh).reach;

const told = new WeakMap<PartMesh, Eye>();
/** From that corner from which most of the part's faces show: a leg of a bent sheet may hide the rest. */
export function telling(mesh: PartMesh): Eye {
  let best = told.get(mesh);
  if (best) return best;
  let most = -1;
  for (const z of [1, -1])
    for (const x of [1, -1])
      for (const y of [-1, 1]) {
        const eye = corner([x, y, z]);
        const seen = new Map<number, number>();
        for (const f of see(mesh, eye, 64, 64, 2).face) if (f >= 0) seen.set(f, (seen.get(f) ?? 0) + 1);
        const shows = [...seen.values()].reduce((n, c) => n + Math.sqrt(c), 0);
        // From above unless below tells clearly more.
        if (shows > most * 1.1) [best, most] = [eye, shows];
      }
  told.set(mesh, best!);
  return best!;
}

interface Solid {
  /** Three numbers a corner; triangles of one face share theirs, two faces never do. */
  points: Float32Array;
  /** At each corner, smooth within its face. */
  normals: Float32Array;
  /** Three corners a triangle. */
  corners: Uint32Array;
  /** Of each triangle. */
  face: Int32Array;
  /** From its middle to the farthest point. */
  reach: number;
}
const solids = new WeakMap<PartMesh, Solid>();

function unpack(text: string): ArrayBuffer {
  const s = atob(text);
  const bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  return bytes.buffer;
}

// Large parts have a hundred thousand triangles: here and in `see` plain numbers, no small arrays.
function solidOf(mesh: PartMesh): Solid {
  const known = solids.get(mesh);
  if (known) return known;
  const p = new Float32Array(unpack(mesh.points));
  const corners = new Uint32Array(unpack(mesh.corners));
  const face = new Int32Array(corners.length / 3);
  mesh.ends.forEach((end, f) => face.fill(f, f ? mesh.ends[f - 1] : 0, end));
  const lo: V3 = [Infinity, Infinity, Infinity];
  const hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i++) {
    lo[i % 3] = Math.min(lo[i % 3]!, p[i]!);
    hi[i % 3] = Math.max(hi[i % 3]!, p[i]!);
  }
  const normals = new Float32Array(p.length);
  for (let t = 0; t < corners.length; t += 3) {
    const [a, b, c] = [corners[t]! * 3, corners[t + 1]! * 3, corners[t + 2]! * 3];
    const [ux, uy, uz] = [p[b]! - p[a]!, p[b + 1]! - p[a + 1]!, p[b + 2]! - p[a + 2]!];
    const [vx, vy, vz] = [p[c]! - p[a]!, p[c + 1]! - p[a + 1]!, p[c + 2]! - p[a + 2]!];
    // As long as the triangle is large, so slivers count little.
    const [nx, ny, nz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    for (let k = 0; k < 3; k++) {
      const i = corners[t + k]! * 3;
      normals[i]! += nx;
      normals[i + 1]! += ny;
      normals[i + 2]! += nz;
    }
  }
  let reach = 0;
  for (let i = 0; i < p.length; i += 3) {
    const l = Math.hypot(normals[i]!, normals[i + 1]!, normals[i + 2]!) || 1;
    for (let k = 0; k < 3; k++) normals[i + k]! /= l;
    reach = Math.max(reach, Math.hypot(p[i]! - (lo[0] + hi[0]) / 2, p[i + 1]! - (lo[1] + hi[1]) / 2, p[i + 2]! - (lo[2] + hi[2]) / 2));
  }
  const s = { points: p, normals, corners, face, reach };
  solids.set(mesh, s);
  return s;
}

/** The first corner of a face in the tables of its solid; null if it has no triangles. */
function cornerOf(mesh: PartMesh, id: string): number | null {
  const f = mesh.faces.indexOf(id);
  const from = f > 0 ? mesh.ends[f - 1]! : 0;
  return f < 0 || from === mesh.ends[f] ? null : solidOf(mesh).corners[from * 3]! * 3;
}
const three = (a: Float32Array, i: number): V3 => [a[i]!, a[i + 1]!, a[i + 2]!];

/** Where a face looks: outward, from its first triangle. */
export function normalOf(mesh: PartMesh, id: string): V3 | null {
  const i = cornerOf(mesh, id);
  return i === null ? null : three(solidOf(mesh).normals, i);
}

/** Whether two faces are the two sides of one plate as thick as `thickness`: cut both, and it is there twice. */
export function samePlate(mesh: PartMesh, a: string, b: string, thickness: number | null): boolean {
  const [n, o] = [normalOf(mesh, a), normalOf(mesh, b)];
  if (thickness === null || !n || !o || dot(n, o) > -0.999) return false;
  const height = (id: string) => dot(n, three(solidOf(mesh).points, cornerOf(mesh, id)!));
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
  const { points, normals, corners, face, reach } = solidOf(mesh);
  const { n, u, v } = axes(eye);
  const count = points.length;
  const flat = new Float32Array(count);
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < count; i += 3) {
    const [px, py, pz] = [points[i]!, points[i + 1]!, points[i + 2]!];
    const x = px * u[0] + py * u[1] + pz * u[2];
    const y = px * v[0] + py * v[1] + pz * v[2];
    flat[i] = x;
    flat[i + 1] = y;
    flat[i + 2] = px * n[0] + py * n[1] + pz * n[2];
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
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
  for (let i = 0; i < count; i += 3) {
    flat[i] = w / 2 + (flat[i]! - mx) * k;
    flat[i + 1] = h / 2 - (flat[i + 1]! - my) * k;
  }
  const { depth, normal } = out;
  for (let t = 0; t < face.length; t++) {
    const a = corners[t * 3]! * 3;
    const b = corners[t * 3 + 1]! * 3;
    const c = corners[t * 3 + 2]! * 3;
    const ax = flat[a]!;
    const ay = flat[a + 1]!;
    const bx = flat[b]! - ax;
    const by = flat[b + 1]! - ay;
    const cx = flat[c]! - ax;
    const cy = flat[c + 1]! - ay;
    const area = bx * cy - by * cx;
    if (Math.abs(area) < 1e-9) continue;
    const xa = Math.max(0, Math.ceil(ax + Math.min(0, bx, cx) - 0.5));
    const xz = Math.min(w - 1, Math.floor(ax + Math.max(0, bx, cx) - 0.5));
    const ya = Math.max(0, Math.ceil(ay + Math.min(0, by, cy) - 0.5));
    const yz = Math.min(h - 1, Math.floor(ay + Math.max(0, by, cy) - 0.5));
    const az = flat[a + 2]!;
    const bz = flat[b + 2]! - az;
    const cz = flat[c + 2]! - az;
    for (let y = ya; y <= yz; y++) {
      const py = y + 0.5 - ay;
      for (let x = xa; x <= xz; x++) {
        const px = x + 0.5 - ax;
        const q = (px * cy - py * cx) / area;
        const r = (bx * py - by * px) / area;
        if (q < 0 || r < 0 || q + r > 1) continue;
        const z = az + q * bz + r * cz;
        const at = y * w + x;
        if (z <= depth[at]!) continue;
        depth[at] = z;
        out.face[at] = face[t]!;
        const p = 1 - q - r;
        for (let i = 0; i < 3; i++) normal[at * 3 + i] = p * normals[a + i]! + q * normals[b + i]! + r * normals[c + i]!;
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
  /** Two faces that go over into each other show no edge. In a small picture a bend is only a few pixels wide. */
  const smooth = s.w < 260 ? 0.8 : 0.97;
  const edge = (a: number, b: number) => {
    if (s.face[a] === s.face[b]) return false;
    if (s.face[a]! < 0 || s.face[b]! < 0) return true;
    const same = s.normal[a * 3]! * s.normal[b * 3]! + s.normal[a * 3 + 1]! * s.normal[b * 3 + 1]! + s.normal[a * 3 + 2]! * s.normal[b * 3 + 2]!;
    return same < smooth || Math.abs(s.depth[a]! - s.depth[b]!) * s.scale > 4;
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
