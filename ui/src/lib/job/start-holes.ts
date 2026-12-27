/**
 * Start holes a program for a sheet too thick to pierce asks for (Entwurf Kanten-Anschnitt):
 * Kerf lists them in the program header as `(Startbohrung 1: X120 Y45)` or
 * `(Start hole 1: X120 Y45)`. The start confirmation asks for them to be drilled.
 */
const LINE = /^\((?:Startbohrung|Start hole) \d+: X(-?[\d.,]+) Y(-?[\d.,]+)\)$/;
/** Dots on the bend lines of a sheet, listed the same way: `(Biegepunkt 1: X50 Y25,5)`. */
const BEND = /^\((?:Biegepunkt|Bend point) \d+: X(-?[\d.,]+) Y(-?[\d.,]+)\)$/;

/** Holes of a part that are drilled later, only marked: `(Bohrpunkt 1: X60 Y60)`. */
const MARK = /^\((?:Bohrpunkt|Drill point) \d+: X(-?[\d.,]+) Y(-?[\d.,]+)\)$/;

/** The start holes listed in the header of `lines`, in their order (work mm). */
export const startHoles = (lines: readonly string[]) => listed(lines, LINE);
/** The middles of holes to be drilled later, likewise. */
export const markPoints = (lines: readonly string[]) => listed(lines, MARK);
/** The places on bend lines to be marked before the cut, likewise. */
export const bendPoints = (lines: readonly string[]) => listed(lines, BEND);

function listed(lines: readonly string[], what: RegExp): [number, number][] {
  const out: [number, number][] = [];
  for (const raw of lines) {
    const l = raw.trim();
    // The header ends at the first machine line.
    if (l !== '' && l !== '%' && !l.startsWith('(')) break;
    const hit = what.exec(l);
    if (hit) out.push([Number(hit[1]!.replace(',', '.')), Number(hit[2]!.replace(',', '.'))]);
  }
  return out;
}

/** True if `lines` start at the sheet edge (Kerf's header for a sheet too thick to pierce). */
export function isEdgeStart(lines: readonly string[]): boolean {
  for (const raw of lines) {
    const l = raw.trim();
    if (l !== '' && l !== '%' && !l.startsWith('(')) return false;
    if (/kein Einstechen: Anschnitt an der Blechkante|no pierce: edge start/.test(l)) return true;
  }
  return false;
}
