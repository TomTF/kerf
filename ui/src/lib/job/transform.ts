/**
 * Rewrites a loaded G-code program before it is shown, checked and sent:
 * a rest job from one contour on (after an aborted cut) and a rotation of X/Y
 * around the work zero (sheet edge not parallel to the machine axes).
 *
 * Both keep one output line per input line where they can, so line numbers in
 * messages and progress still point at the file the operator opened.
 */
import { num } from '../i18n/format';
import { m } from '../i18n/i18n.svelte';
import { thcOutput, TRAVEL } from '../machine-limits';
import { parseLine, type Program, type Vec3 } from './program';

/** Safe height for the first move of a rest job (mm above work zero), as for framing. */
const REST_Z = 15;
/**
 * Sheet rotations beyond this (degrees) are unusual: the edge measurement asks whether both points
 * lie on the front edge before it is taken (Design-Konzept M6).
 */
export const USUAL_ROTATION_DEG = 15;
/** Beyond this (degrees) the measurement is refused: that is almost always a wrong point. */
export const MAX_ROTATION_DEG = 45;
/** Shortest distance between the two edge points (mm); closer points give a poor angle. */
export const MIN_EDGE_DISTANCE = 50;

export interface RestJob {
  text: string;
  /** Contours left out (already cut). */
  skipped: number;
  /** First line of the original file that the rest job contains. */
  fromLine: number;
  /** Lines Kerf put in front of it; rest line `head + k` is original line `fromLine + k - 1`. */
  head: number;
}

/**
 * The part of `text` that starts with contour `index`: everything after the torch-off of
 * the contour before. In front: torch off, lift to safe height (the torch may stand at cut
 * height where it stopped), move to where the original program stood at that line, then the
 * modal state (units, feed, motion mode). Returns the reason when it cannot be done.
 */
export function restFrom(text: string, program: Program, index: number, wco: Vec3 | null): RestJob | string {
  const t = m().jobProgram.rest;
  const contour = program.contours[index];
  if (!contour || index === 0) return t.first;
  const prevOff = program.marks.filter((mark) => mark.kind === 'torchOff' && mark.line < contour.firstLine).at(-1);
  if (!prevOff) return t.noTorchOff;
  const first = program.moves.find((mv) => mv.line > prevOff.line);
  if (!first || first.line > contour.firstLine) return t.noTravel;
  const startLine = first.line;

  const lines = text.split(/\r?\n/);
  const state = modalStateBefore(lines, startLine);
  // Relative moves would start from wherever the machine stopped.
  if (!state.absolute) return t.relative;
  const output = thcOutput();
  const switchesThc = new RegExp(String.raw`M6[24]\s*P0*${output || ''}(?!\d)`, 'i');
  const usesThc = lines.some((l) => switchesThc.test(l.replace(/\(.*?\)/g, '')));
  const top = wco ? TRAVEL.z[1] - 1 - wco[2] : REST_Z;
  const liftZ = Math.min(REST_Z, top);

  // Where the original program stood (mm, work coordinates). Later lines may give only some
  // axes and rely on the others.
  const [sx, sy, sz] = first.from;
  const rest = lines.slice(startLine - 1);
  // Restore Z and X/Y only when the rest does not set them itself before the torch comes on
  // (a line with only X, only Y, or an arc relies on where the machine stands).
  let zSetBeforeTorch = false;
  let xySetBeforeTorch = false;
  for (const raw of rest) {
    const words = parseLine(raw) ?? [];
    const has = (l: string) => words.some((w) => w.l === l);
    if (words.some((w) => w.l === 'M' && (w.v === 3 || w.v === 4))) break;
    zSetBeforeTorch ||= has('Z');
    if (!xySetBeforeTorch && (has('X') || has('Y'))) {
      const arc = words.some((w) => w.l === 'G' && (w.v === 2 || w.v === 3));
      if (!has('X') || !has('Y') || arc) break;
      xySetBeforeTorch = true;
    }
  }
  const head = [
    `(${t.head(index + 1, program.contours.length)})`,
    'M5',
    ...(usesThc ? [`M63 P${output}`] : []),
    'G90 G21',
    `G0 Z${fmt(liftZ)}`,
    ...(xySetBeforeTorch ? [] : [`G0 X${fmt(sx)} Y${fmt(sy)}`]),
    ...(zSetBeforeTorch ? [] : [`G0 Z${fmt(sz)}`]),
    ...(state.inch ? ['G20'] : []),
    ...(state.feed > 0 ? [`F${fmt(state.feed)}`] : []),
  ];

  // The first line may rely on a modal motion mode set before the cut-off.
  const words = parseLine(rest[0] ?? '');
  if (words && words.some((w) => 'XYZ'.includes(w.l)) && !words.some((w) => w.l === 'G' && [0, 1, 2, 3, 38.2].includes(w.v))) {
    rest[0] = `G${state.motion} ${rest[0]}`;
  }
  return { text: [...head, ...rest].join('\n'), skipped: index, fromLine: startLine, head: head.length };
}

interface ModalState {
  absolute: boolean;
  inch: boolean;
  /** In file units per minute. */
  feed: number;
  motion: number;
}

function modalStateBefore(lines: string[], line: number): ModalState {
  const s: ModalState = { absolute: true, inch: false, feed: 0, motion: 0 };
  for (let i = 0; i < line - 1; i++) {
    const words = parseLine(lines[i] ?? '');
    if (!words) continue;
    for (const w of words) {
      if (w.l === 'G') {
        if (w.v === 90) s.absolute = true;
        else if (w.v === 91) s.absolute = false;
        else if (w.v === 20) s.inch = true;
        else if (w.v === 21) s.inch = false;
        else if ([0, 1, 2, 3, 38.2].includes(w.v)) s.motion = w.v;
      } else if (w.l === 'F') s.feed = w.v;
    }
  }
  return s;
}

export interface Rotated {
  text: string;
  /** Lines that cannot be rotated (the job must not run rotated). */
  problems: { line: number; text: string }[];
}

/**
 * Rotates X/Y (and arc centres I/J) by `deg` degrees counter-clockwise around the work zero.
 * Z, G53 machine moves without X/Y and everything else stay as they are.
 */
export function rotateProgram(text: string, deg: number): Rotated {
  const lines = text.split(/\r?\n/);
  if (Math.abs(deg) < 1e-9) return { text, problems: [] };
  const a = (deg * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const rot = (x: number, y: number): [number, number] => [x * cos - y * sin, x * sin + y * cos];

  const problems: Rotated['problems'] = [];
  let absolute = true;
  // Unrotated program position in file units (X/Y only); unknown until a line sets it.
  let px = NaN;
  let py = NaN;

  const out = lines.map((raw, i) => {
    const words = parseLine(raw);
    if (!words || !words.length) return raw;
    const g = words.filter((w) => w.l === 'G').map((w) => w.v);
    if (g.includes(90)) absolute = true;
    if (g.includes(91)) absolute = false;
    const x = words.find((w) => w.l === 'X')?.v;
    const y = words.find((w) => w.l === 'Y')?.v;
    const iv = words.find((w) => w.l === 'I')?.v;
    const jv = words.find((w) => w.l === 'J')?.v;
    const hasXY = x !== undefined || y !== undefined;
    const hasIJ = iv !== undefined || jv !== undefined;
    if (!hasXY && !hasIJ) return raw;

    if (g.includes(53) || g.includes(10) || g.includes(28) || g.includes(30) || g.includes(92)) {
      if (hasXY) problems.push({ line: i + 1, text: m().jobProgram.rotateFixed });
      return raw;
    }

    let rx: number | undefined;
    let ry: number | undefined;
    if (hasXY) {
      if (absolute) {
        px = x ?? px;
        py = y ?? py;
        if (Number.isNaN(px) || Number.isNaN(py)) {
          // Rotating needs both axes; the other one is wherever the machine happens to stand.
          problems.push({ line: i + 1, text: m().jobProgram.rotateOneAxis });
          return raw;
        }
        [rx, ry] = rot(px, py);
      } else {
        const dx = x ?? 0;
        const dy = y ?? 0;
        px += dx;
        py += dy;
        [rx, ry] = rot(dx, dy);
      }
    }
    const [ri, rj] = hasIJ ? rot(iv ?? 0, jv ?? 0) : [undefined, undefined];

    // Rebuild the line: other words in their order, X Y after them, I J last.
    const kept = words.filter((w) => !'XYIJ'.includes(w.l)).map((w) => `${w.l}${fmt(w.v)}`);
    if (rx !== undefined && ry !== undefined) kept.push(`X${fmt(rx)}`, `Y${fmt(ry)}`);
    if (ri !== undefined && rj !== undefined) kept.push(`I${fmt(ri)}`, `J${fmt(rj)}`);
    return kept.join(' ');
  });
  return { text: out.join('\n'), problems };
}

/**
 * Why an edge measurement is refused: the two points are too `close` (distance in mm), point 2 is
 * not to the `right` of point 1, or the edge is `steep`er than MAX_ROTATION_DEG.
 */
export type EdgeError = { kind: 'close'; mm: number } | { kind: 'right' } | { kind: 'steep'; deg: number };

/**
 * Angle (degrees, counter-clockwise) of the edge from point 1 to point 2, both in machine X/Y.
 * `unusual`: steeper than USUAL_ROTATION_DEG, so the operator is asked before it is taken.
 */
export function edgeAngle(p1: [number, number], p2: [number, number]): { deg: number; error: EdgeError | null; unusual: boolean } {
  const dx = p2[0] - p1[0];
  const dy = p2[1] - p1[1];
  const d = Math.hypot(dx, dy);
  if (d < MIN_EDGE_DISTANCE) return { deg: 0, error: { kind: 'close', mm: d }, unusual: false };
  if (dx <= 0) return { deg: 0, error: { kind: 'right' }, unusual: false };
  const deg = (Math.atan2(dy, dx) * 180) / Math.PI;
  if (Math.abs(deg) > MAX_ROTATION_DEG) return { deg, error: { kind: 'steep', deg }, unusual: false };
  return { deg, error: null, unusual: Math.abs(deg) > USUAL_ROTATION_DEG };
}

/** The refusal as the operator reads it, in the current language. */
export function edgeErrorText(e: EdgeError): string {
  const t = m().jobProgram.edge;
  if (e.kind === 'close') return t.tooClose(num(e.mm, 1), MIN_EDGE_DISTANCE);
  if (e.kind === 'right') return t.notRight;
  return t.tooSteep(num(Math.abs(e.deg), 1), MAX_ROTATION_DEG);
}

function fmt(v: number): string {
  const r = Math.round(v * 10000) / 10000;
  return String(Object.is(r, -0) ? 0 : r);
}
