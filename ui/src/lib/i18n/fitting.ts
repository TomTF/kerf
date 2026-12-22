/** What is fitted to the torch, named in the texts: a cartridge (Powermax SYNC) or a nozzle. */
export interface Fitting {
  /** Its name in the UI language (`dataName`). */
  name: string;
  /** Part number, '' without one. */
  part: string;
  nozzle: boolean;
}

const part = (f: Fitting) => (f.part ? ` ${f.part}` : '');

/** `FineCut-Kartusche 428926`, `65-A-Kartusche 428930`, `Düse 1,1 mm`. */
export const fittedDe = (f: Fitting) => (f.nozzle ? `Düse ${f.name}${part(f)}` : `${f.name.replaceAll(' ', '-')}-Kartusche${part(f)}`);

/** `FineCut cartridge 428926`, `1.1 mm nozzle`; `inline`: "the standard cartridge" within a sentence. */
export const fittedEn = (f: Fitting, inline = false) =>
  `${inline && f.name === 'Standard' ? 'standard' : f.name} ${f.nozzle ? 'nozzle' : 'cartridge'}${part(f)}`;

export const upperFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
