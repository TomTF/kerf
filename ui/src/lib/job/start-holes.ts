/**
 * Start holes a program for a sheet too thick to pierce asks for (Entwurf Kanten-Anschnitt):
 * Kerf lists them in the program header as `(Startbohrung 1: X120 Y45)` or
 * `(Start hole 1: X120 Y45)`. The start confirmation asks for them to be drilled.
 */
const LINE = /^\((?:Startbohrung|Start hole) \d+: X(-?[\d.,]+) Y(-?[\d.,]+)\)$/;

/** The start holes listed in the header of `lines`, in their order (work mm). */
export function startHoles(lines: readonly string[]): [number, number][] {
  const out: [number, number][] = [];
  for (const raw of lines) {
    const l = raw.trim();
    // The header ends at the first machine line.
    if (l !== '' && l !== '%' && !l.startsWith('(')) break;
    const hit = LINE.exec(l);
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
