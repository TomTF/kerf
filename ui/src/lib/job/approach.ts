/**
 * The first way of a job that goes on from a contour ("Ab Kontur N fortsetzen"): from wherever the
 * torch stands to where the rest begins. The parts cut before are free and can stand up, so the
 * torch goes there at the top of the Z travel and round them (Design-Konzept 12.8). The rapids after
 * that are the job's own; they were planned round the same parts.
 *
 * Made when the job starts, for the place the torch stands at then. The preview shows the way from
 * where the torch stands now.
 */
import { cam } from '../cam/wasm';
import { TRAVEL } from '../machine-limits';
import { arcPoints, type Contour, type Program, type ReadOptions, type Vec3 } from './program';

/** Below the top of the Z travel (mm), as for the outline run. */
const TOP_MARGIN = 1;
/** Never closer to a cut line than this (mm): 2 mm and half a kerf, as in kerf-cam. */
const HARD = 3;

type Pt = [number, number];

/** The cut line of a contour: the moves with THC on (without the leads), or all of them. */
export function cutLine(p: Program, c: Contour): Pt[] {
  const own = p.moves.filter((mv) => mv.contour === c.index && mv.kind !== 'rapid');
  const thc = own.filter((mv) => mv.thc);
  const pts: Pt[] = [];
  for (const mv of thc.length ? thc : own) {
    if (!pts.length) pts.push([mv.from[0], mv.from[1]]);
    for (const q of mv.arc ? arcPoints(mv.from, mv.to, mv.arc) : [mv.to]) {
      const last = pts.at(-1)!;
      if (Math.hypot(q[0] - last[0], q[1] - last[1]) > 1e-6) pts.push([q[0], q[1]]);
    }
  }
  return pts;
}

const within = (outer: Contour, c: Contour) =>
  outer !== c && outer.bbox.minX < c.bbox.minX && outer.bbox.minY < c.bbox.minY && outer.bbox.maxX > c.bbox.maxX && outer.bbox.maxY > c.bbox.maxY;

/**
 * What stands free once the first `count` contours are cut: the outlines (inside no other contour,
 * or in the hole of one), and holes whose slug is wider than the slats and can stay standing.
 */
export function freeContours(p: Program, count: number, slatSpacing: number): Contour[] {
  return p.contours.slice(0, count).filter((c) => {
    const inside = p.contours.filter((o) => within(o, c)).length;
    const narrow = Math.min(c.bbox.maxX - c.bbox.minX, c.bbox.maxY - c.bbox.minY);
    return inside % 2 === 0 || (slatSpacing > 0 && narrow > slatSpacing);
  });
}

/** Where the program first goes sideways with the torch off; null when it does not start that way. */
export function firstPlace(p: Program): Pt | null {
  const mv = p.moves.find((q) => q.from[0] !== q.to[0] || q.from[1] !== q.to[1]);
  return mv && mv.kind === 'rapid' ? [mv.to[0], mv.to[1]] : null;
}

export interface ApproachFacts {
  /** The rest job, and the whole one behind it (both as turned to the sheet). */
  program: Program;
  full: Program;
  /** Contour the rest starts with (1-based). */
  resumedAt: number;
  /** Where the torch stands (work X/Y), and the work offset. */
  from: Pt;
  wco: Vec3;
  /** Air to free parts and radius of the torch (mm); no air: straight. */
  air: number;
  torchRadius: number;
  slatSpacing: number;
}

/** The lines to send before the rest job; none when it is not known where it begins. */
export function approachLines(f: ApproachFacts): string[] {
  const to = firstPlace(f.program);
  if (!to) return [];
  const lines = ['M5', `G53 G0 Z${fmt(TRAVEL.z[1] - TOP_MARGIN)}`];
  let via: Pt[] = [];
  if (f.air > 0) {
    const free = freeContours(f.full, f.resumedAt - 1, f.slatSpacing).map((c) => cutLine(f.full, c));
    try {
      ({ via } = cam.wayRound({
        from: f.from,
        to,
        free,
        hard: HARD,
        want: f.air + f.torchRadius + 1,
        area: { minX: TRAVEL.x[0] - f.wco[0], minY: TRAVEL.y[0] - f.wco[1], maxX: TRAVEL.x[1] - f.wco[0], maxY: TRAVEL.y[1] - f.wco[1] },
      }));
    } catch {
      // Without the CAM core (not loaded): straight, still at the top of the travel.
    }
  }
  return [...lines, ...[...via, to].map(([x, y]) => `G0 X${fmt(x)} Y${fmt(y)}`)];
}

/**
 * The way to the rest job for its preview (`ReadOptions.way`). When it is not known where the torch
 * stands the preview begins at the first place; null: the program does not begin with a way.
 */
export function shownWay(program: Program, facts: Omit<ApproachFacts, 'from' | 'program'> | null, at: Vec3 | null): ReadOptions['way'] | null {
  const to = firstPlace(program);
  if (!to) return null;
  if (!facts || !at) return { at: [...to, program.moves[0]!.from[2]], lines: [] };
  return { at, lines: approachLines({ ...facts, program, from: [at[0], at[1]] }) };
}

function fmt(v: number): string {
  const r = Math.round(v * 1000) / 1000;
  return String(Object.is(r, -0) ? 0 : r);
}
