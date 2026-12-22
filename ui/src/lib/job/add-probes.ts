/**
 * "Antasten einfügen" (Design-Konzept M4, rule 3): a G-code file that ignites without measuring the
 * sheet gets the probe Kerf's own jobs do (crates/kerf-cam gcode.rs) in front of each such pierce:
 * down to the sheet with the float switch, back up to where it closed, Z0 on the sheet, back to the pierce point at the
 * height the file had there. The file on disk stays as it is; only the loaded job changes.
 *
 * Lines are only added, never changed, so everything else in the file runs as written. The added
 * lines shift the line numbers after them.
 */
import { m } from '../i18n/i18n.svelte';
import { BACK_TO_CONTACT, parseLine } from './program';

/**
 * The probe of Kerf's own jobs (crates/kerf-cam): it never starts lower than MIN_PROBE_START above
 * the sheet (cam.rs) and searches at most PROBE_MAX below the zero (gcode.rs). A test reads both
 * from the Rust source, so they cannot drift apart.
 */
export const MIN_PROBE_START = 3;
export const PROBE_MAX = 20;

export interface ProbeOptions {
  /** Work Z the probe starts from when the torch stands higher (CamOptions.probe_from). */
  from: number;
  /** Work Z the probe searches down to. */
  to: number;
  /** Probe feed (mm/min). */
  feed: number;
  /** Switch travel of the floating head: work Z at the trigger (mm). */
  offset: number;
}

export interface Probed {
  text: string;
  /** Pierces that got a probe. */
  count: number;
}

/**
 * Why Kerf cannot put the probe in: the file moves `relative` (G91) or in inches (G20) where a
 * pierce is, its position there is not known (`unknown`: no X, Y or Z set before, or G53), an arc
 * mode is still active there (`arc`: the line after the probe would read as an arc), or it cuts
 * before it sets any feed (`feed`: it would cut at the probe feed instead of failing the check).
 */
export type ProbeRefusal = 'relative' | 'inch' | 'unknown' | 'arc' | 'feed';

/** Start height of the probe as Kerf's jobs have it (CamOptions::probe_from). */
export function probeFrom(o: { probeStart: number; safeZ: number }): number {
  return Math.min(Math.max(o.probeStart, MIN_PROBE_START), o.safeZ);
}

/**
 * How deep the added probe searches: as deep as the file's own probe where it has one (`own`),
 * else PROBE_MAX. The sheet thickness of Schneiden says nothing about a file from elsewhere, and
 * the probe stops on the sheet anyway.
 */
export function probeTo(text: string): { to: number; own: boolean } {
  for (const raw of text.split(/\r?\n/)) {
    const words = parseLine(raw) ?? [];
    if (!words.some((w) => w.l === 'G' && w.v === 38.2)) continue;
    const z = words.find((w) => w.l === 'Z')?.v;
    if (z !== undefined && z < 0) return { to: Math.max(z, -PROBE_MAX), own: true };
  }
  return { to: -PROBE_MAX, own: false };
}

/** Puts a probe in front of every pierce that has none since the torch was last off. */
export function addProbes(text: string, o: ProbeOptions): Probed | ProbeRefusal {
  const lines = text.split(/\r?\n/);
  const out: string[] = [];
  let absolute = true;
  let inch = false;
  let motion = 0;
  let feed = 0;
  let torch = false;
  let probed = false;
  let count = 0;
  /** A probe went in before the file set any feed: a cut before its first F would take ours. */
  let noFeedYet = false;
  /** Program position (work mm); undefined until a line sets the axis. */
  const pos: (number | undefined)[] = [undefined, undefined, undefined];
  const axes = ['X', 'Y', 'Z'] as const;

  for (const raw of lines) {
    const words = parseLine(raw) ?? [];
    const get = (l: string) => words.find((w) => w.l === l)?.v;
    const g = words.filter((w) => w.l === 'G').map((w) => w.v);
    const mc = words.filter((w) => w.l === 'M').map((w) => w.v);

    // The probe goes in before this line: it runs in the modes the lines before left, so the
    // modal words of this line (G90/G91, G20/G21 too) count only after it.
    const ignites = !torch && (mc.includes(3) || mc.includes(4));
    if (ignites && !probed) {
      if (!absolute) return 'relative';
      if (inch) return 'inch';
      if (motion === 2 || motion === 3) return 'arc';
      const [x, y, z] = pos;
      if (x === undefined || y === undefined || z === undefined) return 'unknown';
      out.push(...probeLines(x, y, z, motion, feed, o));
      count++;
      if (feed <= 0) noFeedYet = true;
    }

    if (g.includes(90)) absolute = true;
    if (g.includes(91)) absolute = false;
    if (g.includes(20)) inch = true;
    if (g.includes(21)) inch = false;
    // Only a torch that was on goes off: an M5 before the first M3 keeps the probe (as readProgram).
    if (mc.includes(5) && torch) {
      torch = false;
      probed = false;
    }
    if (ignites) torch = true;
    const f = get('F');
    if (f !== undefined) {
      feed = f;
      noFeedYet = false;
    }
    for (const code of [0, 1, 2, 3, 38.2]) if (g.includes(code)) motion = code;
    const special = g.includes(10) || g.includes(92) || g.includes(4) || g.includes(53);
    if (noFeedYet && motion !== 0 && !special && axes.some((a) => get(a) !== undefined)) return 'feed';
    if (g.includes(38.2)) probed = true;
    if (g.includes(10) && get('L') === 20) {
      axes.forEach((a, k) => {
        const v = get(a);
        if (v !== undefined) pos[k] = v;
      });
    } else if (g.includes(53)) {
      // Machine coordinates: where that is in work coordinates is not known here.
      axes.forEach((a, k) => {
        if (get(a) !== undefined) pos[k] = undefined;
      });
    } else if (!special) {
      axes.forEach((a, k) => {
        const v = get(a);
        if (v === undefined) return;
        const at = pos[k];
        pos[k] = absolute ? v : at === undefined ? undefined : at + v;
      });
    }
    out.push(raw);
  }
  return { text: out.join('\n'), count };
}

/**
 * Down to the sheet and back to the pierce point at height `z`; then the file's modal motion and
 * feed again, so a later line without G or F runs as the file meant it.
 */
function probeLines(x: number, y: number, z: number, motion: number, feed: number, o: ProbeOptions): string[] {
  const t = m().jobProgram.probe;
  const restore = [motion === 1 ? 'G1' : '', feed > 0 ? `F${fmt(feed)}` : ''].filter(Boolean).join(' ');
  return [
    `(${t.comment})`,
    ...(z > o.from ? [`G0 Z${fmt(o.from)}`] : []),
    `G38.2 Z${fmt(o.to)} F${fmt(o.feed)}`,
    BACK_TO_CONTACT,
    `G10 L20 P1 Z${fmt(-o.offset)}`,
    `G0 X${fmt(x)} Y${fmt(y)} Z${fmt(z)}`,
    ...(restore ? [restore] : []),
  ];
}

/** Why the probe could not be put in, as the operator reads it. */
export function probeRefusalText(r: ProbeRefusal): string {
  return m().jobProgram.probe.refused[r];
}

function fmt(v: number): string {
  const r = Math.round(v * 1000) / 1000;
  return String(Object.is(r, -0) ? 0 : r);
}
