/**
 * Reads a plasma G-code program (Fusion post V1.0.49 or Kerf's own) into moves with timing.
 * Used for the preview, the simulation and the checks; the controller never sees this model.
 *
 * Coordinates are work coordinates (G54) in mm. Supported: G0 G1 G2 G3 (I/J or R, XY plane),
 * G4, G10 L20, G20/G21, G38.2, G53, G90/G91, M3/M5, M62–M65 (THC enable on P0), F, S.
 *
 * Times come from the controller's planner ([`chainTimes`]): moves run on through gentle corners
 * and stop at sharp ones and at every line that waits for them (any M code, G4, G10, a probe).
 */
import { fixed } from '../i18n/format';
import { m } from '../i18n/i18n.svelte';
import { thcOutput } from '../machine-limits';
import { arcBlock, chainTimes, lineBlock, type Block } from './motion';

export type Vec3 = [number, number, number];

/**
 * After a probe: back to where the switch closed (`#5063`, the machine Z FluidNC noted there).
 * It runs on for a moment (2.3 mm at F1000), and `G10 L20` takes the place where it stands.
 */
export const BACK_TO_CONTACT = 'G53 G0 Z#5063';

export type MoveKind = 'rapid' | 'cut' | 'travel' | 'probe';

export interface Move {
  kind: MoveKind;
  from: Vec3;
  to: Vec3;
  /** Arc centre (XY) and direction; absent for straight moves. */
  arc?: { cx: number; cy: number; ccw: boolean };
  feed: number;
  length: number;
  t0: number;
  t1: number;
  line: number;
  /** Contour index (counted per torch-on), or -1 outside a cut. */
  contour: number;
  thc: boolean;
}

export type MarkKind = 'pierce' | 'torchOff' | 'thcOn' | 'thcOff' | 'dwell' | 'offset';

export interface Mark {
  kind: MarkKind;
  at: Vec3;
  t: number;
  line: number;
  contour: number;
}

export interface Contour {
  index: number;
  pierce: Vec3;
  t0: number;
  t1: number;
  firstLine: number;
  bbox: Box;
  length: number;
  /** Probed (G38.2) since the previous torch-off. */
  probed: boolean;
}

export interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface Program {
  lines: string[];
  moves: Move[];
  marks: Mark[];
  contours: Contour[];
  duration: number;
  /** XY extent of all moves, in work coordinates; without the way there (`ReadOptions.way`). */
  bounds: Box | null;
  /** Z range of all moves. */
  zRange: [number, number] | null;
  problems: { line: number; text: string }[];
  /** Torch still on at the end of the program. */
  torchOnAtEnd: boolean;
  /** THC still enabled when the torch went off, per contour. */
  thcOnAtTorchOff: number[];
  /**
   * Arcs after a probe before X and Y were set again. After G38.2 FluidNC takes the position
   * from the step counters (on the Corgi a 0.075 mm grid), so such an arc starts off its
   * programmed point and may fail the controller's arc check (error:33).
   */
  arcsAfterProbe: { line: number; radius: number }[];
}

export interface ReadOptions {
  /** Work coordinate offset, to place G53 machine moves; default: unknown (0). */
  wco?: Vec3;
  /**
   * The way to the program: where the torch stands (work coordinates) and the lines sent before
   * it. Their moves have line 0. Default: from the work zero, no lines.
   */
  way?: { at: Vec3; lines: string[] };
}

const ARC_STEP_RAD = Math.PI / 36; // 5° per drawn segment

/** G codes the reader models (others are reported as problems). 40/49/80: cancel modes, no effect here. */
const G_KNOWN = [0, 1, 2, 3, 4, 10, 17, 20, 21, 38.2, 40, 49, 53, 54, 61, 64, 80, 90, 91, 94];
/** M codes: program end/pause, torch, coolant (no effect), THC output. */
const M_KNOWN = [2, 3, 4, 5, 7, 8, 9, 30, 62, 63, 64, 65];
/** M0/M1 wait for a cycle start; a streamed job would hang without a word. */
const M_PAUSE = [0, 1];

export function readProgram(text: string, opts: ReadOptions = {}): Program {
  const wco = opts.wco ?? [0, 0, 0];
  const lines = text.split(/\r?\n/);
  const moves: Move[] = [];
  const marks: Mark[] = [];
  const contours: Contour[] = [];
  const msg = m().jobProgram;
  const problems: Program['problems'] = [];
  const thcOnAtTorchOff: number[] = [];
  const arcsAfterProbe: Program['arcsAfterProbe'] = [];
  let xyUnsure = false;

  let pos: Vec3 = opts.way?.at ?? [0, 0, 0];
  let motion = 0; // modal G0/G1/G2/G3/38.2
  let absolute = true;
  let scale = 1; // G20 → 25.4
  let feed = 0;
  let torch = false;
  let thc = false;
  const thcOut = thcOutput();
  let t = 0;
  let contour = -1;
  let probedSinceOff = false;
  /**
   * Work Z where a probe stops: Z0 until a G10 L20 right after a probe tells where the last one
   * stopped (the switch travel below the sheet); on a flat sheet the next one stops there too.
   */
  let probeStop = 0;
  /** Where the last probe touched, in the work coordinates now in force (`#5061`…`#5063`). */
  let contact: Vec3 | null = null;
  let ended = false;
  /** Moves since the machine last stood, timed once it stands again. */
  let chain: { move: Move; block: Block }[] = [];
  const sync = () => {
    const times = chainTimes(chain.map((c) => c.block));
    chain.forEach(({ move }, k) => {
      move.t0 = t;
      t += times[k]!;
      move.t1 = t;
    });
    chain = [];
  };

  const before = opts.way?.lines ?? [];
  [...before, ...lines].forEach((raw, i) => {
    const line = Math.max(0, i + 1 - before.length);
    if (beyondAscii(raw)) {
      problems.push({ line, text: msg.beyondAscii });
      return;
    }
    const words = parseLine(raw);
    if (words === null) {
      problems.push({ line, text: msg.unreadable });
      return;
    }
    if (!words.length) return;
    // A probe parameter is a place on the machine: only G53 goes there, each axis by its own.
    if (words.some((w) => w.param) && !(contact && words.some((w) => w.l === 'G' && w.v === 53) && words.every((w) => !w.param || w.l === 'XYZ'[w.param - 5061]))) {
      problems.push({ line, text: msg.unreadable });
      return;
    }
    const get = (l: string) => words.find((w) => w.l === l)?.v;
    const g = words.filter((w) => w.l === 'G').map((w) => w.v);
    const mc = words.filter((w) => w.l === 'M').map((w) => w.v);
    const has = (list: number[], code: number) => list.some((v) => Math.abs(v - code) < 1e-6);

    // Anything the reader does not model would make the preview and the checks wrong.
    for (const v of g) if (!G_KNOWN.some((k) => Math.abs(v - k) < 1e-6)) problems.push({ line, text: msg.unsupported(`G${v}`) });
    for (const v of mc) {
      if (M_PAUSE.includes(v)) problems.push({ line, text: msg.pause(`M${v}`) });
      else if (!M_KNOWN.includes(v)) problems.push({ line, text: msg.unsupported(`M${v}`) });
    }
    if (ended) {
      problems.push({ line, text: msg.afterEnd });
      return;
    }
    if (mc.includes(2) || mc.includes(30)) ended = true;
    // These wait for the moves before them; the marks below need the time they start at.
    if (mc.length || has(g, 4) || has(g, 10)) sync();

    if (has(g, 20)) scale = 25.4;
    if (has(g, 21)) scale = 1;
    if (has(g, 90)) absolute = true;
    if (has(g, 91)) absolute = false;
    const f = get('F');
    if (f !== undefined) feed = f * scale;

    const mark = (kind: MarkKind) => marks.push({ kind, at: [...pos], t, line, contour });

    // THC enable is a digital output (P0 unless the machine profile says otherwise): M62/M64 on,
    // M63/M65 off.
    const p = get('P');
    if ((has(mc, 62) || has(mc, 64)) && (p ?? 0) === thcOut) {
      thc = true;
      mark('thcOn');
    }
    if ((has(mc, 63) || has(mc, 65)) && (p ?? 0) === thcOut) {
      thc = false;
      mark('thcOff');
    }
    // The controller switches the spindle (torch) before the motion of the same block.
    if (has(mc, 5) && torch) {
      torch = false;
      if (thc) thcOnAtTorchOff.push(contour);
      const c = contours[contour];
      if (c) c.t1 = t;
      mark('torchOff');
      contour = -1;
      probedSinceOff = false;
    }
    if (has(mc, 3) || has(mc, 4)) {
      if (!torch) {
        contour = contours.length;
        contours.push({ index: contour, pierce: [...pos], t0: t, t1: t, firstLine: line, bbox: box(pos), length: 0, probed: probedSinceOff });
        mark('pierce');
      }
      torch = true;
    }

    if (has(g, 4)) {
      const secs = Math.max(0, p ?? 0);
      mark('dwell');
      t += secs;
    }

    const target = (): Vec3 | null => {
      const axes = ['X', 'Y', 'Z'] as const;
      if (!axes.some((a) => get(a) !== undefined)) return null;
      return axes.map((a, k) => {
        const v = get(a);
        if (v === undefined) return pos[k]!;
        return absolute ? v * scale : pos[k]! + v * scale;
      }) as Vec3;
    };

    if (has(g, 10) && get('L') === 20) {
      // Redefine the current position; later coordinates are in the new frame.
      const z = get('Z');
      const x = get('X');
      const y = get('Y');
      // Right after a probe, or back at its contact: that is where the next one stops too.
      if (z !== undefined && contact && dist(pos, contact) < 1e-9) probeStop = z * scale;
      const before = pos;
      pos = [x !== undefined ? x * scale : pos[0], y !== undefined ? y * scale : pos[1], z !== undefined ? z * scale : pos[2]];
      if (contact) contact = contact.map((c, k) => c + pos[k]! - before[k]!) as Vec3;
      mark('offset');
    } else if (has(g, 53)) {
      // Machine coordinates for this line only; the motion mode stays modal.
      for (const code of [0, 1]) if (has(g, code)) motion = code;
      const axes = ['X', 'Y', 'Z'] as const;
      const to = axes.map((a, k) => {
        const w = words.find((w) => w.l === a);
        if (!w) return pos[k]!;
        return w.param ? contact![k]! : w.v * scale - wco[k]!;
      }) as Vec3;
      if (motion === 0 && torch) problems.push({ line, text: msg.rapidTorchOn });
      if (motion === 0) push('rapid', to, Infinity);
      else if (motion === 1) push(torch ? 'cut' : 'travel', to, feed);
      else problems.push({ line, text: msg.g53Motion });
    } else {
      for (const code of [0, 1, 2, 3, 38.2]) if (has(g, code)) motion = code;
      // An arc with I/J but no end point is a full circle back to the start.
      const isArc = motion === 2 || motion === 3;
      const to = target() ?? (isArc && (get('I') !== undefined || get('J') !== undefined) ? ([...pos] as Vec3) : null);
      if (to) {
        if (motion === 38.2) xyUnsure = true;
        else if ((motion === 0 || motion === 1) && absolute && get('X') !== undefined && get('Y') !== undefined) xyUnsure = false;
        if (motion === 0 && torch) problems.push({ line, text: msg.rapidTorchOn });
        if (motion === 0) push('rapid', to, Infinity);
        else if (motion === 38.2) {
          // The probe stops on the sheet; without a model of the sheet, assume it flat.
          const stop: Vec3 = [to[0], to[1], Math.max(to[2], probeStop)];
          sync();
          push('probe', stop, feed);
          sync();
          contact = [...pos];
          probedSinceOff = true;
        } else if (motion === 1) push(torch ? 'cut' : 'travel', to, feed);
        else pushArc(to, motion === 3, get('I'), get('J'), get('R'));
      }
    }

    /** Adds a move at `rate` mm/min (Infinity for a rapid); its time is set when the chain ends. */
    function push(kind: MoveKind, to: Vec3, rate: number, arc?: Move['arc'], length = dist(pos, to)) {
      if (length < 1e-9) return;
      if (kind !== 'rapid' && rate <= 0) problems.push({ line, text: msg.noFeed });
      const r = Math.max(rate, 1);
      const block = arc ? arcBlock(pos, to, arc.cx, arc.cy, arc.ccw, r, length) : lineBlock(pos, to, r);
      const move: Move = { kind, from: [...pos], to, arc, feed: block ? Math.min(r, block.speed * 60) : r, length, t0: t, t1: t, line, contour, thc };
      moves.push(move);
      if (block) chain.push({ move, block });
      const c = contours[contour];
      const zOnly = !arc && Math.abs(to[0] - pos[0]) < 1e-9 && Math.abs(to[1] - pos[1]) < 1e-9;
      if (c && kind === 'cut' && !zOnly) {
        c.length += length;
        grow(c.bbox, to);
        if (arc) for (const pt of arcExtremes(pos, to, arc)) grow(c.bbox, pt);
      }
      pos = to;
    }

    function pushArc(to: Vec3, ccw: boolean, iv?: number, jv?: number, r?: number) {
      let cx: number;
      let cy: number;
      if (iv !== undefined || jv !== undefined) {
        cx = pos[0] + (iv ?? 0) * scale;
        cy = pos[1] + (jv ?? 0) * scale;
      } else if (r !== undefined) {
        const c = centreFromRadius(pos, to, r * scale, ccw);
        if (!c) {
          problems.push({ line, text: msg.arcRadius });
          return;
        }
        [cx, cy] = c;
      } else {
        problems.push({ line, text: msg.arcNoCentre });
        return;
      }
      const arc = { cx, cy, ccw };
      const sweep = arcSweep(pos, to, arc);
      const radius = Math.hypot(pos[0] - cx, pos[1] - cy);
      if (xyUnsure) arcsAfterProbe.push({ line, radius });
      const off = Math.abs(Math.hypot(to[0] - cx, to[1] - cy) - radius);
      if (off > arcTolerance(radius)) {
        problems.push({ line, text: msg.arcOff(fixed(off, 3)) });
      }
      const length = Math.hypot(radius * sweep, to[2] - pos[2]);
      push(torch ? 'cut' : 'travel', to, feed, arc, length);
    }
  });
  sync();

  const pts = moves.filter((mv) => mv.line).flatMap((mv) => [mv.from, mv.to, ...(mv.arc ? arcExtremes(mv.from, mv.to, mv.arc) : [])]);
  const bounds = pts.length ? pts.reduce<Box>((b, p) => (grow(b, p), b), box(pts[0]!)) : null;
  const zs = moves.flatMap((mv) => [mv.from[2], mv.to[2]]);
  return {
    lines,
    moves,
    marks,
    contours,
    duration: t,
    bounds,
    zRange: zs.length ? [Math.min(...zs), Math.max(...zs)] : null,
    problems,
    torchOnAtEnd: torch,
    thcOnAtTorchOff,
    arcsAfterProbe,
  };
}

/** Points along an arc (excluding the start), for drawing and bounding boxes. */
export function arcPoints(from: Vec3, to: Vec3, arc: NonNullable<Move['arc']>): Vec3[] {
  const sweep = arcSweep(from, to, arc);
  const r = Math.hypot(from[0] - arc.cx, from[1] - arc.cy);
  const a0 = Math.atan2(from[1] - arc.cy, from[0] - arc.cx);
  const n = Math.max(1, Math.ceil(sweep / ARC_STEP_RAD));
  const out: Vec3[] = [];
  for (let k = 1; k <= n; k++) {
    const f = k / n;
    const a = a0 + (arc.ccw ? 1 : -1) * sweep * f;
    out.push([arc.cx + r * Math.cos(a), arc.cy + r * Math.sin(a), from[2] + (to[2] - from[2]) * f]);
  }
  return out;
}

/**
 * How far an arc's end may lie off its circle, as FluidNC checks it (error:33, Grbl `gc_execute_block`):
 * 0.005 mm, or 0.1 % of the radius on large arcs. Kept in step with kerf-sim.
 */
export function arcTolerance(radius: number): number {
  return Math.max(0.005, 0.001 * radius);
}

/**
 * The points where an arc reaches furthest left, right, down or up (where it crosses an axis
 * through its centre), for exact bounds. Arc ends are not included.
 */
export function arcExtremes(from: Vec3, to: Vec3, arc: NonNullable<Move['arc']>): Vec3[] {
  const sweep = arcSweep(from, to, arc);
  const r = Math.hypot(from[0] - arc.cx, from[1] - arc.cy);
  const a0 = Math.atan2(from[1] - arc.cy, from[0] - arc.cx);
  const out: Vec3[] = [];
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2;
    // Angle from the start to this axis in the direction of travel, in (0, 2π].
    let d = arc.ccw ? a - a0 : a0 - a;
    d -= Math.floor(d / (2 * Math.PI)) * 2 * Math.PI;
    if (d < 1e-12) d += 2 * Math.PI;
    if (d >= sweep) continue;
    const f = d / sweep;
    out.push([arc.cx + r * Math.cos(a), arc.cy + r * Math.sin(a), from[2] + (to[2] - from[2]) * f]);
  }
  return out;
}

/** Position on a move at time `t` (clamped to the move). */
export function positionAt(mv: Move, t: number): Vec3 {
  const f = mv.t1 > mv.t0 ? Math.min(1, Math.max(0, (t - mv.t0) / (mv.t1 - mv.t0))) : 1;
  if (!mv.arc) return [0, 1, 2].map((k) => mv.from[k]! + (mv.to[k]! - mv.from[k]!) * f) as Vec3;
  const sweep = arcSweep(mv.from, mv.to, mv.arc);
  const r = Math.hypot(mv.from[0] - mv.arc.cx, mv.from[1] - mv.arc.cy);
  const a = Math.atan2(mv.from[1] - mv.arc.cy, mv.from[0] - mv.arc.cx) + (mv.arc.ccw ? 1 : -1) * sweep * f;
  return [mv.arc.cx + r * Math.cos(a), mv.arc.cy + r * Math.sin(a), mv.from[2] + (mv.to[2] - mv.from[2]) * f];
}

function arcSweep(from: Vec3, to: Vec3, arc: NonNullable<Move['arc']>): number {
  const a0 = Math.atan2(from[1] - arc.cy, from[0] - arc.cx);
  const a1 = Math.atan2(to[1] - arc.cy, to[0] - arc.cx);
  let sweep = arc.ccw ? a1 - a0 : a0 - a1;
  while (sweep <= 1e-9) sweep += 2 * Math.PI; // same start and end = full circle
  return sweep;
}

function centreFromRadius(from: Vec3, to: Vec3, r: number, ccw: boolean): [number, number] | null {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const d = Math.hypot(dx, dy);
  const h2 = r * r - (d * d) / 4;
  if (d < 1e-9 || h2 < -1e-6) return null;
  const h = Math.sqrt(Math.max(0, h2));
  // Positive R = shorter arc; the centre lies to the left of the chord for G3, right for G2.
  const side = (ccw ? 1 : -1) * (r > 0 ? 1 : -1);
  return [from[0] + dx / 2 - (side * h * dy) / d, from[1] + dy / 2 + (side * h * dx) / d];
}

function dist(a: Vec3, b: Vec3): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
}

function box(p: Vec3): Box {
  return { minX: p[0], minY: p[1], maxX: p[0], maxY: p[1] };
}

function grow(b: Box, p: Vec3) {
  b.minX = Math.min(b.minX, p[0]);
  b.minY = Math.min(b.minY, p[1]);
  b.maxX = Math.max(b.maxX, p[0]);
  b.maxY = Math.max(b.maxY, p[1]);
}

interface Word {
  l: string;
  /** NaN for a parameter. */
  v: number;
  /** Place of the last probe contact: 5061 X, 5062 Y, 5063 Z (`Z#5063`). */
  param?: number;
}

/** Words of one line; `null` if it cannot be read, `[]` for blank or comment-only lines. */
export function parseLine(raw: string): Word[] | null {
  const cleaned = raw
    .replace(/\(.*?\)/g, '')
    .replace(/;.*$/, '')
    .replace(/^\s*%\s*$/, '')
    .replace(/^\s*N\d+/i, '')
    .replace(/\s+/g, '')
    .toUpperCase();
  if (!cleaned) return [];
  const re = /([A-Z])(?:([-+]?(?:\d+\.?\d*|\.\d+))|#(506[123])(?!\d))/y;
  const words: Word[] = [];
  let at = 0;
  while (at < cleaned.length) {
    re.lastIndex = at;
    const match = re.exec(cleaned);
    if (!match) return null;
    words.push(match[3] ? { l: match[1]!, v: NaN, param: Number(match[3]) } : { l: match[1]!, v: Number(match[2]) });
    at = re.lastIndex;
  }
  return words;
}

/**
 * FluidNC reads every byte from 0x80 up as a realtime command (overrides, jog cancel, door), and
 * a character beyond ASCII is made of such bytes. Comments are removed before sending, so only
 * the rest of the line counts.
 */
export function beyondAscii(raw: string): boolean {
  return /[^\x00-\x7f]/.test(sendableText(raw));
}

function sendableText(raw: string): string {
  return raw.replace(/\(.*?\)/g, '').replace(/;.*$/, '').replace(/\s+/g, ' ').trim();
}

/**
 * The line as it goes to the controller: comments removed, spaces collapsed; null for lines
 * without a word (blank, comment, `%`, a bare line number) and for lines that cannot be read.
 */
export function sendableLine(raw: string): string | null {
  if (!parseLine(raw)?.length) return null;
  return sendableText(raw);
}

/** Lines to send to the controller (see sendableLine). */
export function sendableLines(text: string): string[] {
  return text.split(/\r?\n/).flatMap((l) => sendableLine(l) ?? []);
}
