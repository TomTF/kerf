/**
 * Moves points (and circle radii) until every condition of the sketch holds, changing as
 * little as possible. Sketches have tens of values, so a numeric Jacobian and a dense solve
 * are fast enough.
 */
import { DEG, legs, point, pointsOf, sweep, turn, type Con, type Ent, type Sketch } from './model';

export interface Solved {
  /** All conditions hold (to 1e-6 mm). */
  ok: boolean;
  /** Values still free to move: 0 when the sketch is fully defined. */
  free: number;
}

interface Vars {
  get: () => number[];
  set: (v: number[]) => void;
}

function variables(s: Sketch, fixed: Set<number>): Vars {
  const pts = s.pts.filter((p) => !fixed.has(p.id));
  const circles = s.ents.filter((e): e is Extract<Ent, { kind: 'circle' }> => e.kind === 'circle');
  return {
    get: () => [...pts.flatMap((p) => [p.x, p.y]), ...circles.map((c) => c.r)],
    set: (v) => {
      pts.forEach((p, i) => {
        p.x = v[2 * i]!;
        p.y = v[2 * i + 1]!;
      });
      // A radius below 0 would turn the circle inside out.
      circles.forEach((c, i) => (c.r = Math.abs(v[2 * pts.length + i]!)));
    },
  };
}

/** The residuals of all conditions (0 when they hold), arcs keeping both ends on one radius. */
function residuals(s: Sketch): number[] {
  const out: number[] = [];
  const pts = new Map(s.pts.map((p) => [p.id, p]));
  const ents = new Map(s.ents.map((e) => [e.id, e]));
  const P = (id: number) => pts.get(id) ?? point(s, id);
  const ent = (id: number) => ents.get(id);
  const rad = (e: Ent) => (e.kind === 'circle' ? e.r : e.kind === 'arc' ? Math.hypot(P(e.a).x - P(e.c).x, P(e.a).y - P(e.c).y) : 0);
  const dir = (e: Ent) => {
    if (e.kind !== 'line') return [0, 0] as const;
    const dx = P(e.b).x - P(e.a).x;
    const dy = P(e.b).y - P(e.a).y;
    const l = Math.hypot(dx, dy) || 1;
    return [dx / l, dy / l] as const;
  };
  const len = (e: Ent) => (e.kind === 'line' ? Math.hypot(P(e.b).x - P(e.a).x, P(e.b).y - P(e.a).y) : 0);
  for (const e of s.ents) {
    if (e.kind === 'arc') {
      const c = P(e.c);
      out.push(Math.hypot(P(e.a).x - c.x, P(e.a).y - c.y) - Math.hypot(P(e.b).x - c.x, P(e.b).y - c.y));
    }
  }
  for (const c of s.cons) out.push(residual(c));
  return out;

  function residual(c: Con): number {
    const e = ent(c.e);
    const f = 'f' in c ? ent(c.f) : undefined;
    if (!e) return 0;
    switch (c.kind) {
      case 'horizontal':
        return e.kind === 'line' ? P(e.a).y - P(e.b).y : 0;
      case 'vertical':
        return e.kind === 'line' ? P(e.a).x - P(e.b).x : 0;
      case 'length':
        return len(e) - c.value;
      case 'radius':
        return rad(e) - c.value;
      case 'equal':
        if (!f) return 0;
        return e.kind === 'line' && f.kind === 'line' ? len(e) - len(f) : rad(e) - rad(f);
      case 'parallel':
      case 'perpendicular': {
        if (!f) return 0;
        const [ax, ay] = dir(e);
        const [bx, by] = dir(f);
        return c.kind === 'parallel' ? ax * by - ay * bx : ax * bx + ay * by;
      }
      case 'tangent': {
        if (!f) return 0;
        const line = e.kind === 'line' ? e : f.kind === 'line' ? f : null;
        const round = line === e ? f : e;
        if (round.kind === 'line') return 0;
        const m = P(round.c);
        if (line && line.kind === 'line') {
          const a = P(line.a);
          const [ux, uy] = dir(line);
          return Math.abs(ux * (m.y - a.y) - uy * (m.x - a.x)) - rad(round);
        }
        const other = round === e ? f : e;
        if (other.kind === 'line') return 0;
        const n = P(other.c);
        const d = Math.hypot(m.x - n.x, m.y - n.y);
        return c.inside ? d - Math.abs(rad(round) - rad(other)) : d - (rad(round) + rad(other));
      }
      // Angles in radians, like the unit directions of parallel and perpendicular.
      case 'angle': {
        if (e.kind === 'arc') return sweep(s, e) - c.value * DEG;
        if (e.kind !== 'line') return 0;
        const a = P(e.a);
        const b = P(e.b);
        const want = c.side > 0 ? c.value * DEG : Math.PI - c.value * DEG;
        // A line has no direction: 30° and 210° are the same line.
        const d = Math.atan2(b.y - a.y, b.x - a.x) - want;
        return d - Math.PI * Math.round(d / Math.PI);
      }
      case 'between': {
        if (!f || e.kind !== 'line' || f.kind !== 'line') return 0;
        const [p, q, r, t] = legs(e, f).map(P);
        const d = turn(q!.x - p!.x, q!.y - p!.y, t!.x - r!.x, t!.y - r!.y) - c.side * c.value * DEG;
        return d - 2 * Math.PI * Math.round(d / (2 * Math.PI));
      }
    }
  }
}

function jacobian(s: Sketch, vars: Vars, v: number[], r0: number[]): number[][] {
  const cols: number[][] = [];
  for (let j = 0; j < v.length; j++) {
    // Step relative to the value, so large coordinates do not drown in rounding.
    const h = 1e-7 * Math.max(1, Math.abs(v[j]!));
    const w = v.slice();
    w[j]! += h;
    vars.set(w);
    const r = residuals(s);
    cols.push(r.map((x, i) => (x - r0[i]!) / h));
  }
  vars.set(v);
  // Rows: residuals; columns: values.
  return r0.map((_, i) => cols.map((col) => col[i]!));
}

/** Solves A x = b (A square) by elimination with pivoting; null if singular. */
function linear(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]!]);
  for (let k = 0; k < n; k++) {
    let p = k;
    for (let i = k + 1; i < n; i++) if (Math.abs(M[i]![k]!) > Math.abs(M[p]![k]!)) p = i;
    if (Math.abs(M[p]![k]!) < 1e-14) return null;
    [M[k], M[p]] = [M[p]!, M[k]!];
    for (let i = k + 1; i < n; i++) {
      const f = M[i]![k]! / M[k]![k]!;
      if (f === 0) continue;
      for (let j = k; j <= n; j++) M[i]![j]! -= f * M[k]![j]!;
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let t = M[i]![n]!;
    for (let j = i + 1; j < n; j++) t -= M[i]![j]! * x[j]!;
    x[i] = t / M[i]![i]!;
  }
  return x;
}

/** Rank of a matrix (rows × cols). */
function rank(J: number[][]): number {
  const M = J.map((r) => r.slice());
  const rows = M.length;
  const cols = rows ? M[0]!.length : 0;
  const tol = 1e-6 * Math.max(1, ...M.flatMap((row) => row.map(Math.abs)));
  let r = 0;
  for (let c = 0; c < cols && r < rows; c++) {
    let p = r;
    for (let i = r + 1; i < rows; i++) if (Math.abs(M[i]![c]!) > Math.abs(M[p]![c]!)) p = i;
    if (Math.abs(M[p]![c]!) < tol) continue;
    [M[r], M[p]] = [M[p]!, M[r]!];
    for (let i = r + 1; i < rows; i++) {
      const f = M[i]![c]! / M[r]![c]!;
      for (let j = c; j < cols; j++) M[i]![j]! -= f * M[r]![j]!;
    }
    r++;
  }
  return r;
}

/**
 * Brings the sketch in line with its conditions, in place. Points in `fixed` do not move (the
 * point being dragged); `count` false skips counting the open values. Each step is the smallest change that removes the residuals to first
 * order (minimum-norm Gauss-Newton, damped where conditions repeat each other), so parts the
 * conditions do not reach stay where they are.
 */
export function solve(s: Sketch, fixed: Set<number> = new Set(), count = true): Solved {
  const vars = variables(s, fixed);
  let v = vars.get();
  const n = v.length;
  if (n === 0) return { ok: residuals(s).every((x) => Math.abs(x) < 1e-6), free: 0 };
  const norm = (r: number[]) => r.reduce((a, x) => a + x * x, 0);
  let r = residuals(s);
  let mu = 1e-10;
  for (let it = 0; it < 60 && r.some((x) => Math.abs(x) > 1e-10); it++) {
    const J = jacobian(s, vars, v, r);
    const m = r.length;
    const A = Array.from({ length: m }, (_, i) =>
      Array.from({ length: m }, (_, j) => J[i]!.reduce((a, x, k) => a + x * J[j]![k]!, 0) + (i === j ? mu : 0)),
    );
    const y = linear(A, r);
    if (!y) {
      mu = Math.max(mu * 100, 1e-8);
      continue;
    }
    const step = Array.from({ length: n }, (_, k) => -J.reduce((a, row, i) => a + row[k]! * y[i]!, 0));
    let alpha = 1;
    let moved = false;
    for (let tries = 0; tries < 12; tries++) {
      const w = v.map((x, k) => x + alpha * step[k]!);
      vars.set(w);
      const rw = residuals(s);
      if (norm(rw) < norm(r)) {
        v = w;
        r = rw;
        moved = true;
        break;
      }
      alpha /= 2;
    }
    vars.set(v);
    if (!moved) {
      // No progress: the conditions contradict each other, or the damping is too weak.
      if (mu > 1) break;
      mu = Math.max(mu * 100, 1e-8);
    }
  }
  const ok = r.every((x) => Math.abs(x) < 1e-6);
  // Counting the open values is the slow part: skipped while dragging.
  if (!count) return { ok, free: 0 };
  const J = jacobian(s, vars, v, r);
  return { ok, free: n - rank(J) };
}

export interface Freedom {
  /** Sizes still open, not counting where the whole sketch lies and how it is turned. */
  open: number;
  /** Entities that can still change, in drawing order. */
  free: number[];
}

/**
 * Which entities are not fully defined yet. Like the origin of a CAD sketch, the first point of
 * the first entity holds the sketch in place, and while no condition fixes the turn, the
 * direction to the point farthest from it holds the turn. A value is free when it has a share in
 * the null space of the Jacobian that is left then; an entity is free when one of its point
 * coordinates or its radius is.
 */
export function freedom(s: Sketch): Freedom {
  const first = s.ents[0];
  if (!first) return { open: 0, free: [] };
  const vars = variables(s, new Set());
  const v = vars.get();
  const n = v.length;
  const r = residuals(s);
  const J = r.length ? jacobian(s, vars, v, r) : [];
  const at = new Map(s.pts.map((p, i) => [p.id, i]));
  const circles = s.ents.filter((e) => e.kind === 'circle').map((e) => e.id);
  const i0 = at.get(pointsOf(first)[0]!)!;
  const p0 = s.pts[i0]!;
  const unit = (k: number): number[] => Array.from({ length: n }, (_, j) => (j === k ? 1 : 0));
  const pins = [unit(2 * i0), unit(2 * i0 + 1)];
  // Turning about the anchor: does any condition notice?
  const g = Array.from({ length: n }, (_, j) => {
    const p = s.pts[j >> 1];
    if (!p || j >= 2 * s.pts.length) return 0;
    return j % 2 ? p.x - p0.x : -(p.y - p0.y);
  });
  const gn = Math.hypot(...g);
  const turns = gn > 1e-9 && J.every((row) => Math.abs(dot(row, g)) <= 1e-4 * (Math.hypot(...row) * gn || 1));
  if (turns) {
    let far = i0;
    s.pts.forEach((p, i) => {
      if (Math.hypot(p.x - p0.x, p.y - p0.y) > Math.hypot(s.pts[far]!.x - p0.x, s.pts[far]!.y - p0.y)) far = i;
    });
    const q = s.pts[far]!;
    const d = Math.hypot(q.x - p0.x, q.y - p0.y);
    const row = new Array<number>(n).fill(0);
    row[2 * far] = -(q.y - p0.y) / d;
    row[2 * far + 1] = (q.x - p0.x) / d;
    pins.push(row);
  }
  const basis = orthonormal([...pins, ...J]);
  const loose = (j: number) => 1 - basis.reduce((a, q) => a + q[j]! * q[j]!, 0) > 1e-6;
  const free = s.ents
    .filter((e) => {
      const ids = pointsOf(e).map((id) => at.get(id)!);
      if (ids.some((i) => loose(2 * i) || loose(2 * i + 1))) return true;
      return e.kind === 'circle' && loose(2 * s.pts.length + circles.indexOf(e.id));
    })
    .map((e) => e.id);
  return { open: Math.max(0, n - basis.length), free };
}

const dot = (a: number[], b: number[]) => a.reduce((t, x, i) => t + x * b[i]!, 0);

/** Orthonormal basis of the rows' span (Gram-Schmidt, twice for accuracy); rows within 1e-5 of the span so far are dropped. */
function orthonormal(rows: number[][]): number[][] {
  const out: number[][] = [];
  for (const row of rows) {
    const len = Math.hypot(...row);
    if (len < 1e-12) continue;
    let u = row.map((x) => x / len);
    for (let pass = 0; pass < 2; pass++) {
      for (const q of out) {
        const d = dot(u, q);
        u = u.map((x, i) => x - d * q[i]!);
      }
    }
    const rest = Math.hypot(...u);
    if (rest > 1e-5) out.push(u.map((x) => x / rest));
  }
  return out;
}
