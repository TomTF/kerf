/** Names each only once: Onshape and STEP files allow the same one twice. */
export function onceEach(names: string[]): string[] {
  const used = new Set<string>();
  return names.map((name) => {
    let free = name;
    for (let n = 2; used.has(free.toLowerCase()); n++) free = `${name} ${n}`;
    used.add(free.toLowerCase());
    return free;
  });
}

/** Thicknesses this close are the same sheet (mm). */
export const sameSheet = (a: number, b: number) => Math.abs(a - b) < 0.05;
