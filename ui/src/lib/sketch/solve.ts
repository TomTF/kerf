/**
 * Moves points (and circle radii) until every condition of the sketch holds, changing as
 * little as possible, and tells which values are still open. The Jacobian is numeric (central
 * differences) but sparse: a change of one value only re-evaluates the conditions on it.
 */
import { contourTrace } from './contour';
import { DEG, contourPoints, gapValue, isHelp, legs, pointsOf, spanValue, sweep as arcSweep, turn, type Con, type End, type Ent, type New, type Pt, type Sized, type Sketch } from './model';

export interface Solved {
  /** All conditions hold (to 1e-6 mm). */
  ok: boolean;
  /** Largest residual left (mm or radians). */
  worst: number;
  /** Values still free to move: 0 when the sketch is fully defined. */
  free: number;
}

/** One residual (0 when its condition holds) and the values it depends on. */
interface Row {
  f: () => number;
  vars: number[];
  /** Angles wrap: the residual jumps by this much where it does (radians), not a slope. */
  period?: number;
}

/**
 * The sketch as numbers: point coordinates (x, y; the first `coords` values) and then circle
 * radii, and one row per condition.
 */
interface System {
  n: number;
  coords: number;
  get: () => number[];
  set: (v: number[]) => void;
  /** Sets one value. */
  put: (j: number, x: number) => void;
  rows: Row[];
  /** Index of a point's x (its y follows), by point id; fixed points have none. */
  at: Map<number, number>;
  /** Value indices of an entity. */
  varsOf: (e: Ent | undefined) => number[];
}

type Circle = Extract<Ent, { kind: 'circle' }>;

/** `fixed`: points, and circles whose radius stays. */
function system(s: Sketch, fixed: Set<number>): System {
  const movable = s.pts.filter((p) => !fixed.has(p.id));
  const circles = s.ents.filter((e): e is Circle => e.kind === 'circle' && !fixed.has(e.id));
  const coords = 2 * movable.length;
  const at = new Map(movable.map((p, i) => [p.id, 2 * i]));
  const rad = new Map(circles.map((c, i) => [c.id, coords + i]));
  const put = (j: number, x: number) => {
    if (j < coords) {
      const p = movable[j >> 1]!;
      if (j % 2) p.y = x;
      else p.x = x;
    } else {
      // A radius below 0 would turn the circle inside out.
      circles[j - coords]!.r = Math.abs(x);
    }
  };
  const varsOf = (e: Ent | undefined): number[] => {
    if (!e) return [];
    const out = pointsOf(e).flatMap((id) => {
      const j = at.get(id);
      return j === undefined ? [] : [j, j + 1];
    });
    const r = rad.get(e.id);
    return r === undefined ? out : [...out, r];
  };
  const ents = new Map(s.ents.map((e) => [e.id, e]));
  /** Of a condition's end: an element, or a corner by its point. */
  const varsAt = (id: number): number[] => {
    const j = at.get(id);
    return j === undefined ? varsOf(ents.get(id)) : [j, j + 1];
  };
  const res = residuals(s);
  const rows: Row[] = [];
  for (const e of s.ents) if (e.kind === 'arc') rows.push({ f: () => res.arc(e), vars: varsOf(e) });
  for (const c of s.cons) {
    const vars = [...new Set([...varsAt(c.e), ...('f' in c ? varsAt(c.f) : [])])];
    const period = c.kind === 'between' ? 2 * Math.PI : c.kind === 'angle' ? (ents.get(c.e)?.kind === 'line' ? Math.PI : 2 * Math.PI) : undefined;
    rows.push({ f: () => res.con(c), vars, period });
  }
  return {
    n: coords + circles.length,
    coords,
    get: () => [...movable.flatMap((p) => [p.x, p.y]), ...circles.map((c) => c.r)],
    set: (v) => v.forEach((x, j) => put(j, x)),
    put,
    rows,
    at,
    varsOf,
  };
}

/** Residuals of the conditions; arcs keep both ends on one radius. */
function residuals(s: Sketch) {
  const pts = new Map(s.pts.map((p) => [p.id, p]));
  const ents = new Map(s.ents.map((e) => [e.id, e]));
  const P = (id: number): Pt => {
    const p = pts.get(id);
    if (!p) throw new Error(`Punkt ${id} fehlt`);
    return p;
  };
  const rad = (e: Ent) => (e.kind === 'circle' ? e.r : e.kind === 'arc' ? Math.hypot(P(e.a).x - P(e.c).x, P(e.a).y - P(e.c).y) : 0);
  const dir = (e: Ent) => {
    if (e.kind !== 'line') return [0, 0] as const;
    const dx = P(e.b).x - P(e.a).x;
    const dy = P(e.b).y - P(e.a).y;
    const l = Math.hypot(dx, dy) || 1;
    return [dx / l, dy / l] as const;
  };
  const len = (e: Ent) => (e.kind === 'line' ? Math.hypot(P(e.b).x - P(e.a).x, P(e.b).y - P(e.a).y) : 0);
  const sweep = (e: Extract<Ent, { kind: 'arc' }>) => {
    const c = P(e.c);
    let d = Math.atan2(P(e.b).y - c.y, P(e.b).x - c.x) - Math.atan2(P(e.a).y - c.y, P(e.a).x - c.x);
    while (d <= 1e-9) d += 2 * Math.PI;
    while (d > 2 * Math.PI) d -= 2 * Math.PI;
    return d;
  };

  function arc(e: Extract<Ent, { kind: 'arc' }>): number {
    const c = P(e.c);
    return Math.hypot(P(e.a).x - c.x, P(e.a).y - c.y) - Math.hypot(P(e.b).x - c.x, P(e.b).y - c.y);
  }

  const end = (id: number): End | null => {
    const p = pts.get(id);
    if (p) return { at: p, r: 0 };
    const e = ents.get(id);
    if (!e || e.kind === 'path') return null;
    return e.kind === 'line' ? { line: [P(e.a), P(e.b)] } : { at: P(e.c), r: rad(e) };
  };

  function con(c: Con): number {
    if (c.kind === 'span') {
      const [a, b] = [end(c.e), end(c.f)];
      if (!a || !b) return 0;
      const g = spanValue(a, b, c.dir);
      return c.side * g.d - (c.rim ? g.off : 0) - c.value;
    }
    const e = ents.get(c.e);
    const f = 'f' in c ? ents.get(c.f) : undefined;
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
        if (round.kind === 'line' || round.kind === 'path') return 0;
        const m = P(round.c);
        if (line && line.kind === 'line') {
          const a = P(line.a);
          const [ux, uy] = dir(line);
          // They meet at a point: there the radius stands square on the line. The distance alone
          // would say so only to second order, and the point would count as free to slide.
          const joint = round.kind === 'arc' ? [round.a, round.b].find((p) => p === line.a || p === line.b) : undefined;
          if (joint !== undefined) return ux * (P(joint).x - m.x) + uy * (P(joint).y - m.y);
          return Math.abs(ux * (m.y - a.y) - uy * (m.x - a.x)) - rad(round);
        }
        const other = round === e ? f : e;
        if (other.kind === 'line' || other.kind === 'path') return 0;
        const n = P(other.c);
        const d = Math.hypot(m.x - n.x, m.y - n.y);
        return c.inside ? d - Math.abs(rad(round) - rad(other)) : d - (rad(round) + rad(other));
      }
      case 'distance': {
        if (!f || e.kind === 'path' || f.kind === 'path') return 0;
        const g = gapValue(P, e, f);
        return g.kind === 'centres' ? g.d - c.value : c.side * g.d - c.value;
      }
      // Angles in radians, like the unit directions of parallel and perpendicular.
      case 'angle': {
        if (e.kind === 'arc') return sweep(e) - c.value * DEG;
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

  return { arc, con };
}

/** Shortest line or radius in the sketch (mm), the scale of the difference step. */
function shortest(s: Sketch): number {
  const pts = new Map(s.pts.map((p) => [p.id, p]));
  let l = Infinity;
  for (const e of s.ents) {
    if (e.kind === 'circle') l = Math.min(l, e.r);
    else if (e.kind !== 'path') {
      const a = pts.get(e.a);
      const b = pts.get(e.kind === 'line' ? e.b : e.c);
      if (a && b) l = Math.min(l, Math.hypot(a.x - b.x, a.y - b.y));
    }
  }
  return Math.min(1000, Math.max(0.01, Number.isFinite(l) ? l : 1));
}

/**
 * Step of the central differences and the noise it leaves in the Jacobian, relative to its
 * entries: the cut-off error (h/L)² and the rounding of coordinates of size M, ε·M/h.
 */
function differences(s: Sketch): { h: number; noise: number } {
  const L = shortest(s);
  const h = 1e-4 * L;
  let M = 1;
  for (const p of s.pts) M = Math.max(M, Math.abs(p.x), Math.abs(p.y));
  return { h, noise: (h / L) ** 2 + (Number.EPSILON * M) / h };
}

/** Threshold for "zero" in the scaled Jacobian: well above its noise. */
const threshold = (noise: number) => Math.min(1e-4, Math.max(1e-10, 1e3 * noise));

/** Jacobian rows (one per residual, dense over the values), by central differences. */
function jacobian(sys: System, v: number[], h: number): Float64Array[] {
  const J = sys.rows.map(() => new Float64Array(sys.n));
  const on: number[][] = Array.from({ length: sys.n }, () => []);
  sys.rows.forEach((r, i) => r.vars.forEach((j) => on[j]!.push(i)));
  for (let j = 0; j < sys.n; j++) {
    const rows = on[j]!;
    if (!rows.length) continue;
    const x = v[j]!;
    sys.put(j, x + h);
    const up = rows.map((i) => sys.rows[i]!.f());
    sys.put(j, x - h);
    rows.forEach((i, k) => {
      const p = sys.rows[i]!.period;
      let d = up[k]! - sys.rows[i]!.f();
      if (p) d -= p * Math.round(d / p);
      J[i]![j] = d / (2 * h);
    });
    sys.put(j, x);
  }
  return J;
}

/**
 * Reduced row echelon form, in place, rows scaled to 1 first; entries up to `tol` count as
 * zero. Returns the pivot rows and their pivot columns.
 */
function echelon(A: Float64Array[], n: number, tol: number): { rows: Float64Array[]; piv: number[] } {
  const rows = A.filter((row) => {
    let m = 0;
    for (let k = 0; k < n; k++) m = Math.max(m, Math.abs(row[k]!));
    if (m <= tol) return false;
    for (let k = 0; k < n; k++) row[k] = row[k]! / m;
    return true;
  });
  const piv: number[] = [];
  let r = 0;
  for (let c = 0; c < n && r < rows.length; c++) {
    let p = -1;
    let best = tol;
    for (let i = r; i < rows.length; i++) {
      const x = Math.abs(rows[i]![c]!);
      if (x > best) {
        best = x;
        p = i;
      }
    }
    if (p < 0) continue;
    [rows[r], rows[p]] = [rows[p]!, rows[r]!];
    const R = rows[r]!;
    const inv = 1 / R[c]!;
    for (let k = c; k < n; k++) R[k] = R[k]! * inv;
    for (let i = 0; i < rows.length; i++) {
      const Ri = rows[i]!;
      const f = Ri[c]!;
      if (i === r || f === 0) continue;
      for (let k = c; k < n; k++) Ri[k] = Ri[k]! - f * R[k]!;
      Ri[c] = 0;
    }
    piv.push(c);
    r++;
  }
  return { rows: rows.slice(0, r), piv };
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

/** Largest absolute value; NaN counts as infinite. */
function largest(r: number[]): number {
  let m = 0;
  for (const x of r) m = Number.isNaN(x) ? Infinity : Math.max(m, Math.abs(x));
  return m;
}

function dot(a: Float64Array, b: Float64Array): number {
  let t = 0;
  for (let i = 0; i < a.length; i++) t += a[i]! * b[i]!;
  return t;
}

/** Dot product where `a` is zero outside the indices `on`. */
function sparseDot(a: Float64Array, b: Float64Array, on: number[]): number {
  let t = 0;
  for (const k of on) t += a[k]! * b[k]!;
  return t;
}

export interface SolveOptions {
  /** Points that do not move (the point being dragged), and circles that keep their radius. */
  fixed?: Set<number>;
  /** Count the open values (the slow part); default true. */
  count?: boolean;
  /** While dragging: no second try in stages, the next pointer move comes soon anyway. */
  dragging?: boolean;
}

/**
 * Brings the sketch in line with its conditions, in place. Each step is the smallest change
 * that removes the residuals to first order (minimum-norm Gauss-Newton), so parts the conditions
 * do not reach stay where they are. A large jump that does not converge in one go (turning a
 * long bar by 60°) is tried again in stages: the residuals are brought down a part at a time, so
 * the shape is carried along instead of being bent out of the way.
 */
export function solve(s: Sketch, { fixed = new Set(), count = true, dragging = false }: SolveOptions = {}): Solved {
  const own = contourPoints(s);
  const sys = system(s, own.size ? new Set([...fixed, ...own]) : fixed);
  const n = sys.n;
  if (n === 0) {
    const worst = largest(sys.rows.map((row) => row.f()));
    return { ok: worst < 1e-6, worst, free: 0 };
  }
  const { h, noise } = differences(s);
  const v0 = sys.get();
  let v = descend(sys, h);
  let worst = largest(sys.rows.map((row) => row.f()));
  if (worst >= 1e-6 && !dragging) {
    sys.set(v0);
    v = staged(sys, h);
    worst = largest(sys.rows.map((row) => row.f()));
  }
  const ok = worst < 1e-6;
  if (!count) return { ok, worst, free: 0 };
  return { ok, worst, free: n - echelon(jacobian(sys, v, h), n, threshold(noise)).piv.length };
}

/**
 * Brings the residuals from where they are to zero in stages, each solved from the last; a stage
 * that fails is halved. Ends on the last stage that held, near the start rather than somewhere
 * wild when the conditions contradict each other.
 */
function staged(sys: System, h: number): number[] {
  const r0 = sys.rows.map((row) => row.f());
  let good = sys.get();
  let t = 0;
  let dt = 1 / 4;
  while (t < 1 && dt >= 1 / 32) {
    const next = Math.min(1, t + dt);
    sys.set(good);
    const aim = r0.map((x) => x * (1 - next));
    const v = descend(sys, h, aim);
    if (largest(offset(sys, aim)) < 1e-8) {
      [good, t] = [v, next];
      dt *= 2;
    } else dt /= 2;
  }
  sys.set(good);
  return good;
}

/** Residuals less the values aimed at; angles wrapped. */
function offset(sys: System, aim: number[] | null): number[] {
  return sys.rows.map((row, i) => {
    const d = row.f() - (aim?.[i] ?? 0);
    return row.period ? d - row.period * Math.round(d / row.period) : d;
  });
}

/**
 * Gauss-Newton steps with Levenberg-Marquardt damping until the residuals reach `aim` (zero by
 * default) or no step helps any more; returns the values reached (also set in the sketch). Each
 * residual is weighed by how fast it changes (the length of its Jacobian row), so an angle counts
 * as the distance its line's end has to travel: turning a long bar is then a step that pays off,
 * even though it stretches the bar a little first. The damping grows while steps fail
 * (conditions that repeat or contradict each other) and shrinks again once they succeed.
 */
function descend(sys: System, h: number, aim: number[] | null = null): number[] {
  let v = sys.get();
  const n = v.length;
  let r = offset(sys, aim);
  if (largest(r) <= 1e-10) return v;
  const m = r.length;
  let J = jacobian(sys, v, h);
  const w = J.map((row) => 1 / Math.min(1e6, Math.max(1e-6, Math.sqrt(dot(row, row)))));
  const cost = (x: number[]) => x.reduce((a, xi, i) => a + (xi * w[i]!) ** 2, 0);
  let c = cost(r);
  let mu = 1e-10;
  for (let it = 0; it < 100 && largest(r) > 1e-10; it++) {
    if (it > 0) J = jacobian(sys, v, h);
    // Rows weighed as above: (W J Jᵀ W + μ) y = W r, step −Jᵀ W y. A row is zero outside its own values.
    const A = Array.from({ length: m }, (_, i) =>
      Array.from({ length: m }, (_, j) => w[i]! * w[j]! * sparseDot(J[i]!, J[j]!, sys.rows[i]!.vars) + (i === j ? mu : 0)),
    );
    const y = linear(
      A,
      r.map((x, i) => x * w[i]!),
    );
    if (!y) {
      mu = Math.max(mu * 100, 1e-8);
      continue;
    }
    const step = new Array<number>(n).fill(0);
    J.forEach((row, i) => row.forEach((x, k) => (step[k]! -= x * w[i]! * y[i]!)));
    let alpha = 1;
    let moved = false;
    for (let tries = 0; tries < 12; tries++) {
      const next = v.map((x, k) => x + alpha * step[k]!);
      sys.set(next);
      const rn = offset(sys, aim);
      const cn = cost(rn);
      if (cn < c) {
        [v, r, c] = [next, rn, cn];
        moved = true;
        break;
      }
      alpha /= 2;
    }
    sys.set(v);
    if (moved) mu = Math.max(mu / 10, 1e-10);
    // No progress even with strong damping: the conditions contradict each other.
    else if (mu > 1e4) break;
    else mu = Math.max(mu * 100, 1e-8);
  }
  return v;
}

export interface Freedom {
  /** Sizes still open, not counting where each separate piece lies and how it is turned. */
  open: number;
  /** Entities that can still change, in drawing order. */
  free: number[];
}

/**
 * Separate pieces of the sketch: entities joined by a shared point or a condition. A piece that
 * lies inside another one's closed outline is a hole in it and belongs to it; while that outline
 * is still open, inside its box is enough. In a free contour a hole stays on its own: there is no
 * side to measure it from, where it was put is where it goes.
 */
export function pieces(s: Sketch): Ent[][] {
  const up = new Map(s.ents.map((e) => [e.id, e.id]));
  const root = (id: number): number => {
    let r = id;
    while (up.get(r) !== r) r = up.get(r)!;
    up.set(id, r);
    return r;
  };
  const join = (a: number, b: number) => {
    if (up.has(a) && up.has(b)) up.set(root(a), root(b));
  };
  const byPoint = new Map<number, number>();
  for (const e of s.ents) {
    for (const p of pointsOf(e)) {
      const other = byPoint.get(p);
      if (other === undefined) byPoint.set(p, e.id);
      else join(e.id, other);
    }
  }
  const owner = (id: number) => (up.has(id) ? id : (byPoint.get(id) ?? id));
  for (const c of s.cons) if ('f' in c) join(owner(c.e), owner(c.f));
  const groups = (): Ent[][] => {
    const g = new Map<number, Ent[]>();
    for (const e of s.ents) {
      const r = root(e.id);
      const list = g.get(r);
      if (list) list.push(e);
      else g.set(r, [e]);
    }
    return [...g.values()];
  };
  const pts = new Map(s.pts.map((p) => [p.id, p]));
  const box = (es: Ent[]) => {
    const b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    for (const e of es) {
      if (e.kind === 'path') {
        for (const p of trace(s, e)) {
          b.minX = Math.min(b.minX, p.x);
          b.minY = Math.min(b.minY, p.y);
          b.maxX = Math.max(b.maxX, p.x);
          b.maxY = Math.max(b.maxY, p.y);
        }
        continue;
      }
      const c = e.kind === 'line' ? null : pts.get(e.c)!;
      const r = e.kind === 'circle' ? e.r : e.kind === 'arc' ? Math.hypot(pts.get(e.a)!.x - c!.x, pts.get(e.a)!.y - c!.y) : 0;
      for (const id of pointsOf(e)) {
        const p = pts.get(id)!;
        b.minX = Math.min(b.minX, p.x - r);
        b.minY = Math.min(b.minY, p.y - r);
        b.maxX = Math.max(b.maxX, p.x + r);
        b.maxY = Math.max(b.maxY, p.y + r);
      }
    }
    return { ...b, area: (b.maxX - b.minX) * (b.maxY - b.minY) };
  };
  const all = groups().map((es) => ({ es, b: box(es), traces: es.map((e) => trace(s, e)) }));
  const within = (g: (typeof all)[number], o: (typeof all)[number]) =>
    o.b.area > g.b.area &&
    o.b.minX <= g.b.minX &&
    o.b.minY <= g.b.minY &&
    o.b.maxX >= g.b.maxX &&
    o.b.maxY >= g.b.maxY &&
    (!closed(o.es) || g.traces.every((t) => t.every((p) => inside(p, o.traces))));
  for (const g of all) {
    // The smallest larger piece around it.
    const around = all.filter((o) => o !== g && within(g, o)).sort((a, b) => a.b.area - b.b.area)[0];
    if (around && ![...g.es, ...around.es].some((e) => e.kind === 'path')) join(g.es[0]!.id, around.es[0]!.id);
  }
  return groups();
}

type XY = { x: number; y: number };

/** Points along an entity: the ends of a line, an arc or circle every 10° at most. */
function trace(s: Sketch, e: Ent): XY[] {
  const P = (id: number) => s.pts.find((p) => p.id === id)!;
  if (e.kind === 'line') return [P(e.a), P(e.b)];
  if (e.kind === 'path') return contourTrace(P, e, 0.1);
  const c = P(e.c);
  const r = e.kind === 'circle' ? e.r : Math.hypot(P(e.a).x - c.x, P(e.a).y - c.y);
  const a0 = e.kind === 'circle' ? 0 : Math.atan2(P(e.a).y - c.y, P(e.a).x - c.x);
  const sw = e.kind === 'circle' ? 2 * Math.PI : arcSweep(s, e);
  const n = Math.max(2, Math.ceil(sw / (Math.PI / 18)));
  return Array.from({ length: n + 1 }, (_, k) => ({ x: c.x + r * Math.cos(a0 + (sw * k) / n), y: c.y + r * Math.sin(a0 + (sw * k) / n) }));
}

/** Whether lines and arcs close up: every end meets an even number of others. Circles and free contours are closed. */
export function closed(es: Ent[]): boolean {
  const ends = new Map<number, number>();
  for (const e of es) if (e.kind !== 'circle' && e.kind !== 'path') for (const p of [e.a, e.b]) ends.set(p, (ends.get(p) ?? 0) + 1);
  return [...ends.values()].every((k) => k % 2 === 0);
}

/** Even-odd test of a point against the traced outline: a ray to the right crosses it an odd number of times. */
export function inside(p: XY, traces: XY[][]): boolean {
  let odd = false;
  for (const t of traces) {
    for (let i = 1; i < t.length; i++) {
      const a = t[i - 1]!;
      const b = t[i]!;
      if (a.y > p.y !== b.y > p.y && p.x < a.x + ((p.y - a.y) * (b.x - a.x)) / (b.y - a.y)) odd = !odd;
    }
  }
  return odd;
}

/**
 * Which entities are not fully defined yet. Like the origin of a CAD sketch, the first point of
 * each separate piece holds it in place, and while no condition fixes its turn, the direction
 * to its farthest point holds the turn. A value is free when it has a share in the null space
 * of the Jacobian that is left then; an entity is free when one of its point coordinates or its
 * radius is. The reduced row echelon form shows that directly: a value is held only if it has a
 * pivot and its pivot row is empty in all columns without one. The loose end of a helper line
 * is held along its line: a helper line's length is never asked for.
 */
export function freedom(s: Sketch): Freedom {
  if (!s.ents.length) return { open: 0, free: [] };
  const sys = system(s, contourPoints(s));
  const n = sys.n;
  if (n === 0) return { open: 0, free: [] };
  const v = sys.get();
  const { h, noise } = differences(s);
  const tol = threshold(noise);
  const J = jacobian(sys, v, h);
  const pts = new Map(s.pts.map((p) => [p.id, p]));
  const pins: Float64Array[] = [];
  const unit = (j: number) => {
    const row = new Float64Array(n);
    row[j] = 1;
    return row;
  };
  for (const piece of pieces(s)) {
    // Joined to a free contour, whose corners hold it.
    if (piece.some((e) => e.kind === 'path')) continue;
    const anchor = pointsOf(piece[0]!)[0]!;
    const i0 = sys.at.get(anchor)!;
    pins.push(unit(i0), unit(i0 + 1));
    const own = new Set(piece.flatMap((e) => sys.varsOf(e)));
    if (!turns(sys, J, v, own, tol)) continue;
    const p0 = pts.get(anchor)!;
    let far = p0;
    for (const id of new Set(piece.flatMap(pointsOf))) {
      const p = pts.get(id)!;
      if (Math.hypot(p.x - p0.x, p.y - p0.y) > Math.hypot(far.x - p0.x, far.y - p0.y)) far = p;
    }
    const d = Math.hypot(far.x - p0.x, far.y - p0.y);
    // A lone circle turns onto itself: nothing to hold.
    if (d < 1e-9) continue;
    const row = new Float64Array(n);
    const j = sys.at.get(far.id)!;
    row[j] = -(far.y - p0.y) / d;
    row[j + 1] = (far.x - p0.x) / d;
    pins.push(row);
  }
  // A helper line only carries distances: how far its loose end runs on is nobody's business.
  // That end (no other element uses it) is held along the line, so its length is never open.
  const uses = new Map<number, number>();
  for (const e of s.ents) for (const id of pointsOf(e)) uses.set(id, (uses.get(id) ?? 0) + 1);
  for (const e of s.ents) {
    if (e.kind !== 'line' || !isHelp(e)) continue;
    const a = pts.get(e.a)!;
    const b = pts.get(e.b)!;
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    if (d < 1e-9) continue;
    for (const id of [e.a, e.b]) {
      if (uses.get(id) !== 1) continue;
      const row = new Float64Array(n);
      const j = sys.at.get(id)!;
      row[j] = (b.x - a.x) / d;
      row[j + 1] = (b.y - a.y) / d;
      pins.push(row);
    }
  }
  const { rows, piv } = echelon([...pins, ...J], n, tol);
  const pivot = new Uint8Array(n);
  for (const c of piv) pivot[c] = 1;
  const held = new Uint8Array(n);
  rows.forEach((row, i) => {
    for (let k = 0; k < n; k++) if (!pivot[k] && Math.abs(row[k]!) > tol) return;
    held[piv[i]!] = 1;
  });
  const free = s.ents.filter((e) => sys.varsOf(e).some((j) => !held[j])).map((e) => e.id);
  return { open: n - piv.length, free };
}

/**
 * The conditions that already say what `con` would ("ergibt sich schon"), by their ids; null when
 * it would hold something new. Its row of the Jacobian is then a sum of theirs: those with a share
 * in it are the ones without which it would be open. Measured on the sketch as it is.
 */
export function impliedBy(s: Sketch, con: New<Con>): number[] | null {
  const sys = system({ ...s, cons: [...s.cons, { ...con, id: -1 } as Con] }, contourPoints(s));
  const n = sys.n;
  const m = sys.rows.length - 1;
  if (n === 0) return [];
  const { h, noise } = differences(s);
  const tol = threshold(noise);
  // Each row with its own share behind it, scaled to 1.
  const rows = jacobian(sys, sys.get(), h).map((J, i) => {
    const row = new Float64Array(n + m);
    const top = J.reduce((a, x) => Math.max(a, Math.abs(x)), 0) || 1;
    J.forEach((x, k) => (row[k] = x / top));
    if (i < m) row[n + i] = 1;
    return row;
  });
  const own = rows.pop()!;
  const minus = (a: Float64Array, b: Float64Array, c: number) => {
    const f = a[c]! / b[c]!;
    if (f === 0) return;
    for (let k = 0; k < n + m; k++) a[k] = a[k]! - f * b[k]!;
    a[c] = 0;
  };
  let left = rows;
  for (let c = 0; c < n; c++) {
    const best = left.reduce<Float64Array | null>((a, r) => (Math.abs(r[c]!) > Math.max(tol, a ? Math.abs(a[c]!) : 0) ? r : a), null);
    if (!best) {
      if (Math.abs(own[c]!) > tol) return null;
      continue;
    }
    left = left.filter((r) => r !== best);
    for (const r of left) minus(r, best, c);
    minus(own, best, c);
  }
  const arcs = m - s.cons.length;
  return s.cons.filter((_, i) => Math.abs(own[n + arcs + i]!) > 1e-6).map((c) => c.id);
}

/**
 * Whether turning a piece changes none of its conditions. Each row is tested on its own points,
 * turned about their middle, so far-away coordinates do not drown a small part.
 */
function turns(sys: System, J: Float64Array[], v: number[], own: Set<number>, tol: number): boolean {
  return sys.rows.every((row, i) => {
    const xs = row.vars.filter((j) => j < sys.coords && j % 2 === 0 && own.has(j));
    if (xs.length < 2) return true;
    const cx = xs.reduce((a, j) => a + v[j]!, 0) / xs.length;
    const cy = xs.reduce((a, j) => a + v[j + 1]!, 0) / xs.length;
    const Ji = J[i]!;
    let d = 0;
    let gg = 0;
    let jj = 0;
    for (const j of xs) {
      const gx = -(v[j + 1]! - cy);
      const gy = v[j]! - cx;
      d += Ji[j]! * gx + Ji[j + 1]! * gy;
      gg += gx * gx + gy * gy;
    }
    for (const j of row.vars) jj += Ji[j]! ** 2;
    return Math.abs(d) <= tol * Math.sqrt(jj * gg);
  });
}
