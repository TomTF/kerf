import { describe, expect, it } from 'vitest';
import { readAnswer, shape, type Assumption, type Plan, type Shape } from './plan';
import { numbersIn, review } from './said';

function plan(outline: Shape, cutouts: Shape[] = [], assumptions: Assumption[] = [], missing: string[] = []): Plan {
  const a = readAnswer(JSON.stringify({ question: '', answers: [], name: 'T', outline, cutouts, assumptions, missing }));
  if (a.kind !== 'plan') throw new Error(JSON.stringify(a));
  return a.plan;
}
const rect = (width: number, height: number, corner = 0) => shape({ kind: 'rect', width, height, corner });
const hole = (x: number, y: number, diameter: number, repeat?: Partial<Shape['repeat']> & { kind: Shape['repeat']['kind'] }) => shape({ kind: 'circle', x, y, diameter, repeat });
/** Rows in short: `0.width` for a size, the word for a number not used. */
const rows = (p: Plan, text: string) =>
  review(p, text).rows.map((r) => (r.kind === 'assumed' || r.kind === 'unsaid' ? r.refs.map((x) => `${x.shape}.${x.field}`).join('+') || r.kind : r.kind === 'unused' ? `?${r.raw}` : r.kind === 'sides' ? `sides ${r.values.join(',')}` : r.kind));

describe('numbers in the text', () => {
  const values = (t: string) => numbersIn(t).map((n) => n.values);
  it('reads commas, points, units, inches, words and threads', () => {
    expect(values('12,5')).toEqual([[12.5]]);
    expect(values('1.200')).toEqual([[1.2, 1200]]);
    expect(values('1.234,5')).toEqual([[1234.5]]);
    expect(values('60x120')).toEqual([[60], [120]]);
    expect(values('6 x 12 cm')).toEqual([[6, 60], [12, 120]]);
    expect(values('1,5 m')).toEqual([[1.5, 1500]]);
    expect(values('1/2 Zoll')).toEqual([[0.5, 12.7]]);
    expect(values('zwei Löcher')).toEqual([[2]]);
    expect(numbersIn('4x M8, 3 mm')).toMatchObject([{ raw: '4' }, { raw: 'M8', thread: true }, { raw: '3', values: [3] }]);
  });
});

describe('what the operator said', () => {
  const text = 'Flansch 350, innen 100, 8 Löcher für M24 auf Teilkreis 240, das Loch rechts oben weglassen';
  const holes = hole(0, 0, 26, { kind: 'circle', count: 8, diameter: 240, start: 0, skip: [1] });
  const flange = (assumptions: Assumption[]) => plan(shape({ kind: 'circle', diameter: 350 }), [hole(0, 0, 100), holes], assumptions);

  it('the flange: what the model decided is listed, whether it says so or not', () => {
    const told = [
      { label: 'Löcher', reason: 'M24 plus 2 mm Luft', shape: 2, field: 'diameter' as const },
      { label: '350 ist außen', reason: 'nicht die Nennweite', shape: 0, field: 'diameter' as const },
      { label: 'Erstes Loch', reason: 'ganz oben', shape: 2, field: 'start' as const },
    ];
    expect(rows(flange(told), text)).toEqual(['2.diameter', '0.diameter', '2.start']);
    // "oben" in the text speaks of the hole left out: the first place then counts as said.
    expect(rows(flange([]), text)).toEqual(['2.diameter']);
    expect(review(flange(told), text).said).toEqual([{ shape: 1, field: 'diameter' }, { shape: 2, field: 'count' }, { shape: 2, field: 'circle' }]);
  });

  it('a number changed or dropped by the model shows', () => {
    const wrong = plan(shape({ kind: 'circle', diameter: 350 }), [hole(0, 0, 100), hole(0, 0, 26, { kind: 'circle', count: 8, diameter: 250, start: 0 })]);
    expect(rows(wrong, text)).toEqual(['2.diameter', '2.circle', '?240']);
    expect(rows(plan(rect(60, 120)), 'Platte 60x120, Radius 5, S235')).toEqual(['?5', '?235']);
  });

  it('a lug: the distance from the edge covers both ends, the middle has to be said', () => {
    const p = plan(rect(60, 120), [hole(30, 20, 11, { kind: 'row', count: 2, dy: 80 })]);
    expect(rows(p, 'Lasche 60 x 120, zwei Löcher für M10, 20 vom Rand')).toEqual(['1.diameter', '1.x']);
    expect(rows(p, 'Lasche 60 x 120, zwei Löcher 11 mittig, 20 vom Rand')).toEqual([]);
    expect(rows(p, 'Lasche 60 x 120, zwei Löcher 11 mittig, Abstand 80')).toEqual([]);
    // Nothing said about where: both ways are open.
    expect(rows(p, 'Lasche 60 x 120, zwei Löcher 11')).toEqual(['1.x', '1.y', '1.dy']);
  });

  it('a plate with corner holes, sizes in cm', () => {
    const p = plan(rect(200, 100, 5), [hole(15, 15, 9, { kind: 'grid', columns: 2, rows: 2, dx: 170, dy: 70 })]);
    const got = rows(p, 'Platte 20 x 10 cm, Ecken R5, 4 Löcher 9 mm, 15 vom Rand');
    expect(got).toEqual([]);
    const names = (refs: { shape: number; field: string }[]) => refs.map((r) => `${r.shape}.${r.field}`);
    const r = review(p, 'Platte 20 x 10 cm, Ecken R5, 4 Löcher 9 mm, 15 vom Rand');
    expect(names(r.said)).toEqual(['0.width', '0.height', '0.corner', '1.diameter', '1.x', '1.y']);
    expect(names(r.follows)).toEqual(['1.columns', '1.rows', '1.dx', '1.dy']);
  });

  it('equal cutouts are one row', () => {
    const p = plan(rect(100, 50), [hole(20, 25, 6.6), hole(70, 25, 6.6)]);
    expect(rows(p, '100x50 mit Löchern für M6, 20 vom Rand links und 30 vom Rand rechts, mittig')).toEqual(['1.diameter+2.diameter']);
  });

  it('a free shape is one row for all of it, and a number in the text is not found among its corners', () => {
    const zigzag = shape({ kind: 'polygon', points: Array.from({ length: 12 }, (_, i) => ({ x: (i % 2 ? 40 : 80) * Math.cos((i * Math.PI) / 6), y: (i % 2 ? 40 : 80) * Math.sin((i * Math.PI) / 6), r: 0 })) });
    expect(rows(plan(zigzag), 'Stern 160 breit')).toEqual(['free']);
    expect(rows(plan(zigzag), 'Stern 160 breit, Zacken 41')).toEqual(['free', '?41']);
  });
  it('polygons: sides that follow from two numbers need no row, others do', () => {
    const l = (t: number) => shape({ kind: 'polygon', points: [[0, 0], [100, 0], [100, t], [t, t], [t, 80], [0, 80]].map(([x, y]) => ({ x: x!, y: y!, r: 0 })) });
    expect(rows(plan(l(30)), 'Winkel 100 x 80, 30 breit')).toEqual([]);
    expect(rows(plan(l(25)), 'Winkel 100 x 80')).toEqual(['sides 25,75,55']);
    const hex = shape({ kind: 'polygon', points: Array.from({ length: 6 }, (_, i) => ({ x: (30 / Math.sqrt(3)) * Math.cos((i * Math.PI) / 3), y: (30 / Math.sqrt(3)) * Math.sin((i * Math.PI) / 3), r: 0 })) });
    expect(rows(plan(hex), 'Sechskant Schlüsselweite 30')).toEqual([]);
  });

  it('places left out unasked, and what could not be drawn', () => {
    const p = plan(shape({ kind: 'circle', diameter: 350 }), [holes], [], ['Fase nicht gezeichnet']);
    expect(rows(p, 'Flansch 350, 8 Löcher 26 auf 240, oben eins')).toEqual(['skipped', 'missing']);
  });
});
