import { describe, expect, it } from 'vitest';
import { readAnswer, shape, type Assumption, type Plan, type Shape } from './plan';
import { numbersIn, review } from './said';

function plan(outline: Shape, cutouts: Shape[] = [], assumptions: Assumption[] = [], missing: string[] = [], read: string[] = []): Plan {
  const a = readAnswer(JSON.stringify({ question: '', answers: [], name: 'T', outline, cutouts, assumptions, missing, read }));
  if (a.kind !== 'plan') throw new Error(JSON.stringify(a));
  return a.plan;
}
const rect = (width: number, height: number, corner = 0) => shape({ kind: 'rect', width, height, corner });
const hole = (x: number, y: number, diameter: number, repeat?: Partial<Shape['repeat']> & { kind: Shape['repeat']['kind'] }) => shape({ kind: 'circle', x, y, diameter, repeat });
/** Rows in short: `0.width` for a size, the word for a number not used. */
const rows = (p: Plan, text: string) =>
  review(p, text).rows.map((r) => (r.kind === 'assumed' || r.kind === 'unsaid' ? r.refs.map((x) => `${x.shape}.${x.field}`).join('+') || r.kind : r.kind === 'unused' ? `?${r.raw}` : r.kind === 'read' ? `!${r.raw}` : r.kind === 'sides' ? `sides ${r.values.join(',')}` : r.kind));
/** Sizes read from the photo that need no tick, with where they went. */
const read = (p: Plan, text: string) => review(p, text).read.map((r) => [r.raw, ...r.refs.map((x) => `${x.shape}.${x.field}`)].join(' '));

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

describe('what the photo says', () => {
  const four = (d: number) => hole(15, 15, d, { kind: 'grid', columns: 2, rows: 2, dx: 170, dy: 70 });
  const sketched = (read: string[], d = 9) => plan(rect(200, 100, 5), [four(d)], [], [], read);
  const all = ['200', '100', '15', 'R5', '4x ⌀9'];

  it('needs no tick when it is drawn; it is listed with where it went', () => {
    expect(rows(sketched(all), '')).toEqual([]);
    expect(read(sketched(all), '')).toEqual(['200 0.width', '100 0.height', '15 1.x 1.y', 'R5 0.corner', '4x ⌀9 1.diameter']);
    expect(review(sketched(all), '')).toMatchObject({ said: [], follows: [{ field: 'columns' }, { field: 'rows' }, { field: 'dx' }, { field: 'dy' }] });
  });
  it('is not listed where the operator said the same', () => {
    expect(read(sketched(all), 'Platte 200 x 100')).toEqual(['15 1.x 1.y', 'R5 0.corner', '4x ⌀9 1.diameter']);
  });
  it('a size read and not drawn is a row, and so is one drawn and not read; how many holes shows in the photo', () => {
    expect(rows(sketched([...all, '40']), '')).toEqual(['!40']);
    expect(rows(sketched(all.slice(0, 4)), '')).toEqual(['1.diameter']);
    expect(read(sketched(all.slice(0, 4)), '')).toEqual(['200 0.width', '100 0.height', '15 1.x 1.y', 'R5 0.corner']);
  });
  it('a size the model also lists as its own doing still says where it went', () => {
    const p = plan(rect(200, 100, 5), [four(9)], [{ label: 'Alle Ecken gleich', reason: 'nur einmal bemaßt', shape: 0, field: 'corner' }], [], all);
    expect(rows(p, '')).toEqual(['0.corner']);
    expect(read(p, '')).toContain('R5 0.corner');
  });
  /** An angle with two holes and a long hole, as a drawing gives its sizes. */
  const angle = (cutouts: Shape[], sizes: string[]) =>
    plan(shape({ kind: 'polygon', points: [[0, 0], [40, 0], [40, 50], [120, 50], [120, 90], [0, 90]].map(([x, y]) => ({ x: x!, y: y!, r: 0 })) }), cutouts, [], [], sizes);
  const slot = shape({ kind: 'slot', x: 87.5, y: 70, width: 35, height: 10 });
  const sizes = ['120', '90', '40', '15', '20', '⌀9', '25', '75', 'R5'];
  it('a long hole is found by the centres and the radius of its ends, holes by the step from one to the next', () => {
    const p = angle([hole(20, 15, 9, { kind: 'row', count: 2, dy: 25 }), slot], sizes);
    expect(rows(p, '')).toEqual([]);
    expect(read(p, '')).toEqual(['120', '90', '40', '15 1.y', '20 1.x', '⌀9 1.diameter', '25 1.dy 2.width', '75 2.x', 'R5 2.height']);
    // The same holes drawn one by one.
    expect(rows(angle([hole(20, 15, 9), hole(20, 40, 9), slot], sizes), '')).toEqual([]);
    // The long hole elsewhere: where it lies is not what was read.
    expect(rows(angle([hole(20, 15, 9), hole(20, 40, 9), { ...slot, x: 81 }], sizes), '')).toEqual(['3.x']);
  });
  it('the number of corners is no size of the photo', () => {
    expect(rows(angle([hole(20, 15, 9)], ['120', '90', '40', '15', '20', '⌀9', '6']), '')).toEqual(['!6']);
  });
  it('a size from an inner edge counts as given, but only in a drawing', () => {
    const p = (sizes: string[]) => angle([hole(95, 70, 9)], sizes);
    expect(rows(p(['120', '90', '40', '50', '55', '20', '⌀9']), '')).toEqual([]);
    expect(rows(p([]), 'Winkel 120 x 90, Schenkel 40, innen 50, Loch 9, 55 und 20')).toContain('?55');
  });
  it('a thread leads to its holes, the size of the hole is still to be checked', () => {
    const p = plan(rect(200, 100, 5), [four(11)], [], [], ['200', '100', '15', 'R5', 'M10']);
    expect(review(p, '').read.find((r) => r.raw === 'M10')).toEqual({ raw: 'M10', shapes: [1], refs: [] });
    expect(rows(p, '')).toEqual(['1.diameter']);
  });
  it('sides of a polygon that follow from two sizes read need no row of their own', () => {
    const l = shape({ kind: 'polygon', points: [[0, 0], [100, 0], [100, 30], [30, 30], [30, 80], [0, 80]].map(([x, y]) => ({ x: x!, y: y!, r: 0 })) });
    expect(rows(plan(l, [], [], [], ['100', '80', '30']), '')).toEqual([]);
    expect(rows(plan(l, [], [], [], ['100', '80']), '')).toEqual(['sides 30,70,50']);
  });
  it('a size put right by the operator holds, the old one is gone', () => {
    const change = 'Auf dem Foto steht 10 statt 4x ⌀9';
    expect(rows(sketched([...all.slice(0, 4), '4x ⌀10'], 10), change)).toEqual([]);
    // Still listed by the model, though no longer drawn: nothing to check.
    expect(rows(sketched(all, 10), change)).toEqual([]);
    // Still drawn: what the operator said is missing.
    expect(rows(sketched([...all.slice(0, 3), '4x ⌀9'], 9), 'Auf dem Foto steht 12 statt 4x ⌀9')).toContain('?12');
  });
  it('"14 statt 11" names one number that holds, in every sentence', () => {
    expect(numbersIn('Löcher 14 statt 11, 20 vom Rand').map((n) => n.raw)).toEqual(['14', '20']);
    expect(numbersIn('three holes instead of four, 9 rather than M8').map((n) => n.raw)).toEqual(['9', 'three']);
    expect(numbersIn('statt der Bohrung ein Langloch 9 x 30').map((n) => n.raw)).toEqual(['9', '30']);
  });
});
