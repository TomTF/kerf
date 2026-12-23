/** Where a size read from the photo stands in the drawing: its labels and sides, found by the number. */
import { numbersIn } from './said';

export interface Seek {
  /** Lit up when nothing in the drawing carries the number itself. */
  ents: number[];
  /** Those of the labels that say it. */
  labels: (texts: string[]) => Set<string>;
  /** A side of this length (mm) is meant. */
  side: (length: number) => boolean;
}

/** `⌀9`, `R5`, `45°`: a diameter, a radius, an angle. */
const sign = (t: string) => (/[⌀ø]/i.test(t) ? 'd' : /(^|[^a-z])r\s*\d/i.test(t) ? 'r' : t.includes('°') ? 'a' : '');
/** How many there are of it is not the size: `4x ⌀9`, `3 × 25 = 75`. */
const COUNT = /^\s*\d+\s*[x×]\s*(?=[⌀ør]|.*=)/i;

const valuesOf = (t: string) => numbersIn(t.replace(COUNT, '')).flatMap((n) => (n.thread ? [] : n.values));
const near = (a: number, b: number) => Math.abs(a - b) < 0.051;

export function seek(raw: string, ents: number[]): Seek {
  const own = valuesOf(raw);
  const is = sign(raw);
  const fits = (v: number) => own.some((o) => near(o, v));
  return {
    ents,
    labels: (texts) => {
      const all = texts.filter((t) => valuesOf(t).some(fits));
      const same = all.filter((t) => sign(t) === is);
      // Written without its sign it can still be a diameter or a radius, never an angle.
      return new Set(same.length || is ? same : all.filter((t) => sign(t) !== 'a'));
    },
    side: (length) => !is && fits(length),
  };
}
