/**
 * The sample parts: descriptions with what the drawing must have. They show how well a model
 * draws before it is trusted with a real part. Written as an operator would say it.
 */
import type { Lang } from '../i18n/i18n.svelte';
import { sizeOf, type Answer, type Plan, places } from './plan';

export interface Sample {
  text: Record<Lang, string>;
  /** Null: something is missing, the model has to ask. */
  want: { w: number; h: number; /** Diameter of each round hole, 0 for one that is not round; in any order. */ holes: number[]; /** Area left of the outline without holes, for shapes a box does not tell apart. */ area?: number } | null;
}

const n = (count: number, d: number) => Array<number>(count).fill(d);

export const SAMPLES: Sample[] = [
  { text: { de: 'Platte 200 x 100', en: 'Plate 200 x 100' }, want: { w: 200, h: 100, holes: [], area: 20000 } },
  { text: { de: 'Platte 200 x 100, 4 Löcher 9 mm in den Ecken, Mitte 15 vom Rand', en: 'Plate 200 x 100, 4 holes 9 mm in the corners, centres 15 from the edges' }, want: { w: 200, h: 100, holes: n(4, 9) } },
  { text: { de: 'Scheibe 120, Loch 40 in der Mitte', en: 'Disc 120, hole 40 in the middle' }, want: { w: 120, h: 120, holes: [40] } },
  { text: { de: 'Flansch außen 350, innen 100, 8 Löcher 26 auf Teilkreis 240, das Loch rechts oben weglassen', en: 'Flange 350 outside, bore 100, 8 holes 26 on bolt circle 240, leave out the hole at the upper right' }, want: { w: 350, h: 350, holes: [100, ...n(7, 26)] } },
  { text: { de: 'Lasche 60 breit, 120 lang, zwei Löcher 11 mittig, je 20 von den kurzen Seiten', en: 'Lug 60 wide, 120 long, two holes 11 on the centre line, each 20 from the short sides' }, want: { w: 60, h: 120, holes: n(2, 11) } },
  { text: { de: 'Lasche 60 breit, 120 lang, ein Ende halbrund, dort Loch 25 im Mittelpunkt der Rundung', en: 'Lug 60 wide, 120 long over all, one end a half circle, a hole 25 at the centre of that round' }, want: { w: 60, h: 120, holes: [25], area: 60 * 90 + (Math.PI * 900) / 2 } },
  { text: { de: 'Winkel in L-Form, Schenkel 100 und 80, beide 30 breit', en: 'L shape, legs 100 and 80, both 30 wide' }, want: { w: 100, h: 80, holes: [], area: 100 * 30 + 50 * 30 } },
  { text: { de: 'Knotenblech dreieckig, rechter Winkel, 150 x 100', en: 'Triangular gusset, right angle, 150 x 100' }, want: { w: 150, h: 100, holes: [], area: 7500 } },
  { text: { de: 'Platte 300 x 200 mit Ecken R20 und Ausschnitt 150 x 80 in der Mitte', en: 'Plate 300 x 200 with corners R20 and a cutout 150 x 80 in the middle' }, want: { w: 300, h: 200, holes: [0], area: 60000 - (4 - Math.PI) * 400 } },
  { text: { de: 'Leiste 400 x 40, 9 Löcher 6 mm im Abstand 45, mittig in beide Richtungen', en: 'Strip 400 x 40, 9 holes 6 mm at 45 spacing, centred both ways' }, want: { w: 400, h: 40, holes: n(9, 6) } },
  { text: { de: 'Platte 100 x 60 mit zwei senkrechten Langlöchern 9 breit und 30 lang, Mitten 20 vom linken und rechten Rand, mittig in der Höhe', en: 'Plate 100 x 60 with two upright slots 9 wide and 30 long, centres 20 from the left and right edge, centred in height' }, want: { w: 100, h: 60, holes: [0, 0] } },
  { text: { de: 'Ring außen 20 cm, innen 12 cm', en: 'Ring 20 cm outside, 12 cm inside' }, want: { w: 200, h: 200, holes: [120] } },
  { text: { de: 'Sechskant Schlüsselweite 50 mit Loch 20 in der Mitte', en: 'Hexagon 50 across the flats with a hole 20 in the middle' }, want: { w: 57.735, h: 50, holes: [20], area: 2165.06 } },
  { text: { de: 'Platte 150 x 150, Lochbild 5 mal 5 Löcher 8 mm, Abstand 25, mittig', en: 'Plate 150 x 150, 5 by 5 holes 8 mm at 25 spacing, centred' }, want: { w: 150, h: 150, holes: n(25, 8) } },
  { text: { de: 'T-Form: oben Balken 120 x 25, darunter mittig Steg 30 breit und 75 lang', en: 'T shape: a bar 120 x 25 at the top, below it in the middle a web 30 wide and 75 long' }, want: { w: 120, h: 100, holes: [], area: 120 * 25 + 30 * 75 } },
  { text: { de: 'Platte 180 x 90, rechts eine offene Nut von der rechten Kante 40 tief und 20 breit, mittig in der Höhe', en: 'Plate 180 x 90 with an open notch from the right edge, 40 deep and 20 wide, centred in height' }, want: { w: 180, h: 90, holes: [], area: 180 * 90 - 800 } },
  { text: { de: 'U-Form 120 breit, 100 hoch, alle drei Seiten 20 breit, oben offen', en: 'U shape 120 wide, 100 high, all three sides 20 wide, open at the top' }, want: { w: 120, h: 100, holes: [], area: 120 * 100 - 80 * 80 } },
  { text: { de: 'Runde Platte 160 mit 6 Schlitzen 12 x 40, strahlenförmig, Mitte auf Durchmesser 100', en: 'Round plate 160 with 6 slots 12 x 40, pointing outwards, centres on diameter 100' }, want: { w: 160, h: 160, holes: n(6, 0) } },
  { text: { de: 'Eine rechteckige Platte mit vier Löchern in den Ecken', en: 'A rectangular plate with four holes in the corners' }, want: null },
  { text: { de: 'Flansch 200 mit 6 Löchern', en: 'Flange 200 with 6 holes' }, want: null },
];

/** Whether an answer to a sample is right. */
export function passes(s: Sample, answer: Answer): boolean {
  if (!s.want) return answer.kind === 'question';
  if (answer.kind !== 'plan') return false;
  const p: Plan = answer.plan;
  const near = (a: number, b: number, by = 0.2) => Math.abs(a - b) <= by;
  const { w, h, area } = sizeOf(p.outline);
  // Lying or standing: the operator can turn it on the sheet.
  if (!(near(w, s.want.w) && near(h, s.want.h)) && !(near(w, s.want.h) && near(h, s.want.w))) return false;
  if (s.want.area !== undefined && !near(area, s.want.area, s.want.area * 0.005)) return false;
  const holes = p.cutouts.flatMap((c) => Array<number>(places(c)).fill(c.kind === 'circle' ? c.diameter : 0)).sort((a, b) => a - b);
  const want = [...s.want.holes].sort((a, b) => a - b);
  return holes.length === want.length && holes.every((d, i) => near(d, want[i]!));
}
