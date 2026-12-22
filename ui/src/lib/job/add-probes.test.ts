import { afterEach, describe, expect, it } from 'vitest';
import { locale } from '../i18n/i18n.svelte';
import { addProbes, MIN_PROBE_START, PROBE_MAX, probeFrom, probeRefusalText, probeTo, type ProbeOptions } from './add-probes';
import { checkProgram, listFindings } from './checks';
import { FILE_WITHOUT_PROBE, PLATE_WITH_HOLE } from './fixtures';
import { readProgram } from './program';
// The Rust source the probe values come from (they must stay the same).
import camRs from '../../../../crates/kerf-cam/src/cam.rs?raw';
import gcodeRs from '../../../../crates/kerf-cam/src/gcode.rs?raw';

const opts: ProbeOptions = { from: 6, to: -8, feed: 1000, offset: 1.5 };
/** The test plate as a file without its probes. */
const bare = PLATE_WITH_HOLE.split('\n')
  .filter((l) => !/^G38\.2|^G10 L20/.test(l))
  .join('\n');

afterEach(() => {
  locale.lang = 'de';
});

describe('addProbes', () => {
  it('probes before every pierce that has none, as Kerf jobs do', () => {
    expect(readProgram(bare).contours.every((c) => !c.probed)).toBe(true);
    const r = addProbes(bare, opts);
    if (typeof r === 'string') throw new Error(r);
    expect(r.count).toBe(2);
    const p = readProgram(r.text);
    expect(p.problems).toEqual([]);
    expect(p.contours.every((c) => c.probed)).toBe(true);
    // X and Y are set again after the probe: no arc starts off the step grid.
    expect(p.arcsAfterProbe).toEqual([]);
    expect(checkProgram(p, null).findings.filter((f) => f.level === 'error')).toEqual([]);
    // Right before the first M3: down to the sheet, Z0 there, back to the pierce point at its height.
    const lines = r.text.split('\n');
    const at = lines.indexOf('M3 S1000');
    expect(lines.slice(at - 5, at)).toEqual(['(Kerf: Blech antasten)', 'G38.2 Z-8 F1000', 'G53 G0 Z#5063', 'G10 L20 P1 Z-1.5', 'G0 X25 Y20 Z3.8']);
  });

  it('only adds lines: the file is otherwise as it was', () => {
    const r = addProbes(bare, opts);
    if (typeof r === 'string') throw new Error(r);
    // Every line of the file comes in its order; six lines more per probe at most.
    const out = r.text.split('\n');
    let at = 0;
    for (const line of bare.split('\n')) {
      at = out.indexOf(line, at) + 1;
      expect(at, line).toBeGreaterThan(0);
    }
    expect(out.length - bare.split('\n').length).toBeLessThanOrEqual(6 * r.count);
  });

  it('leaves a file that probes as it is', () => {
    expect(addProbes(PLATE_WITH_HOLE, opts)).toEqual({ text: PLATE_WITH_HOLE, count: 0 });
  });

  it('starts the probe from its own height when the torch ignites higher up', () => {
    const r = addProbes('G90 G21\nG0 X10 Y10 Z12\nM3\nG1 X20 F1000\nM5', opts);
    if (typeof r === 'string') throw new Error(r);
    expect(r.text.split('\n').slice(2, 8)).toEqual(['(Kerf: Blech antasten)', 'G0 Z6', 'G38.2 Z-8 F1000', 'G53 G0 Z#5063', 'G10 L20 P1 Z-1.5', 'G0 X10 Y10 Z12']);
  });

  it('gives back the file feed and motion mode, so a later line without them runs as meant', () => {
    const text = 'G90 G21\nG0 X10 Y10 Z3.8\nG1 F500\nM3\nZ1.5\nX40';
    const r = addProbes(text, opts);
    if (typeof r === 'string') throw new Error(r);
    expect(r.text).toContain('G0 X10 Y10 Z3.8\nG1 F500\nM3');
    const cut = readProgram(r.text).moves.filter((mv) => mv.kind === 'cut');
    expect(cut.map((mv) => mv.feed)).toEqual([500, 500]);
  });

  it('probes the twelve pierces of a CAM file that has none', () => {
    const before = checkProgram(readProgram(FILE_WITHOUT_PROBE), null).findings.filter((f) => f.level === 'error');
    expect(before).toHaveLength(12);
    const r = addProbes(FILE_WITHOUT_PROBE, opts);
    if (typeof r === 'string') throw new Error(r);
    expect(r.count).toBe(12);
    const p = readProgram(r.text);
    expect(p.contours).toHaveLength(12);
    expect(checkProgram(p, null).findings).toEqual([]);
  });

  it('refuses where its lines would not mean what they say', () => {
    expect(addProbes('G91\nG0 X10 Y10 Z3\nM3', opts)).toBe('relative');
    expect(addProbes('G90 G20\nG0 X1 Y1 Z0.2\nM3', opts)).toBe('inch');
    expect(addProbes('G90\nG0 X10 Y10\nM3', opts)).toBe('unknown');
    expect(addProbes('G90\nG0 X10 Y10 Z3\nG53 G0 Z-5\nM3', opts)).toBe('unknown');
    expect(addProbes('G90\nG0 X10 Y10 Z3\nG2 X10 Y10 I5 J0\nM3', opts)).toBe('arc');
    expect(probeRefusalText('inch')).toMatch(/Zoll/);
    locale.lang = 'en';
    expect(probeRefusalText('inch')).toMatch(/inches/);
  });

  it('refuses a file that cuts before it sets a feed: it must not cut at the probe feed', () => {
    expect(addProbes('G90 G21\nG0 X10 Y10 Z3\nM3\nG1 X40\nM5', opts)).toBe('feed');
    // A feed on the first cut is fine: nothing runs at the probe feed.
    const r = addProbes('G90 G21\nG0 X10 Y10 Z3\nM3\nG1 X40 F2500\nM5', opts);
    if (typeof r === 'string') throw new Error(r);
    expect(r.count).toBe(1);
    expect(readProgram(r.text).moves.filter((mv) => mv.kind === 'cut').map((mv) => mv.feed)).toEqual([2500]);
    expect(probeRefusalText('feed')).toBe('Die Datei schneidet, bevor sie einen Vorschub (F) nennt: Antasten kann Kerf nicht einfügen.');
  });

  it('puts the probe before the modal words of the ignition line: they count only after it', () => {
    // G91 on the M3 line: the probe still runs absolute, as the lines before left it.
    const r = addProbes('G90 G21\nG0 X10 Y10 Z3\nG91 M3\nG1 X5 F2000\nG90\nM5', opts);
    if (typeof r === 'string') throw new Error(r);
    expect(r.count).toBe(1);
    expect(r.text.split('\n').slice(2, 7)).toEqual(['(Kerf: Blech antasten)', 'G38.2 Z-8 F1000', 'G53 G0 Z#5063', 'G10 L20 P1 Z-1.5', 'G0 X10 Y10 Z3']);
    // G90 on the M3 line after G91: the probe would run relative, so it is refused.
    expect(addProbes('G91 G21\nG0 X10 Y10 Z3\nG90 M3', opts)).toBe('relative');
    expect(addProbes('G90 G20\nG0 X1 Y1 Z0.2\nG21 M3', opts)).toBe('inch');
  });

  it('an M5 while the torch is off keeps the probe: no second probe, the count matches the check', () => {
    const text = 'G90 G21\nG0 X10 Y10 Z3\nG38.2 Z-8 F1000\nG10 L20 P1 Z-1.5\nG0 Z3\nM5\nM3\nG1 X40 F2000\nM5\nG0 X60 Z3\nM3\nG1 X80\nM5';
    const unprobed = readProgram(text).contours.filter((c) => !c.probed).length;
    expect(unprobed).toBe(1);
    const r = addProbes(text, opts);
    if (typeof r === 'string') throw new Error(r);
    expect(r.count).toBe(unprobed);
    expect(readProgram(r.text).contours.every((c) => c.probed)).toBe(true);
  });

  it('reads N words and ignores an M3 inside a comment', () => {
    const text = 'N10 G90 G21\nN20 G0 X10 Y10 Z3 (M3 kommt gleich)\nN30 M3\nN40 G1 X40 F2000\nN50 M5';
    const r = addProbes(text, opts);
    if (typeof r === 'string') throw new Error(r);
    expect(r.count).toBe(1);
    const lines = r.text.split('\n');
    expect(lines.indexOf('(Kerf: Blech antasten)')).toBe(2);
    expect(readProgram(r.text).contours.every((c) => c.probed)).toBe(true);
  });

  it('gives back G1 without F where the file had no feed before the pierce', () => {
    // A move without feed before the pierce stays the file's own problem: the check still finds it.
    const r = addProbes('G90 G21\nG0 X10 Y10 Z3\nG1 Z2\nM3\nX40 F2000', opts);
    if (typeof r === 'string') throw new Error(r);
    expect(readProgram(r.text).problems.map((pr) => pr.line)).toEqual([3]);
    const ok = addProbes('G90 G21\nG0 X10 Y10 Z3\nG1\nM3\nX40 F2000', opts);
    if (typeof ok === 'string') throw new Error(ok);
    expect(ok.text.split('\n').slice(3, 9)).toEqual(['(Kerf: Blech antasten)', 'G38.2 Z-8 F1000', 'G53 G0 Z#5063', 'G10 L20 P1 Z-1.5', 'G0 X10 Y10 Z3', 'G1']);
  });

  it('searches as deep as the file probes elsewhere, else 20 mm', () => {
    expect(probeTo(FILE_WITHOUT_PROBE)).toEqual({ to: -PROBE_MAX, own: false });
    expect(probeTo('G90\nG38.2 Z-12 F800\nM3')).toEqual({ to: -12, own: true });
    // A deeper probe in the file is held to the depth Kerf's own probe searches.
    expect(probeTo('G90\nG38.2 Z-50 F800\nM3')).toEqual({ to: -PROBE_MAX, own: true });
  });

  it('starts the probe as Kerf jobs do: at least 3 mm, never above the safe height', () => {
    expect(probeFrom({ probeStart: 6, safeZ: 15 })).toBe(6);
    expect(probeFrom({ probeStart: 1, safeZ: 15 })).toBe(MIN_PROBE_START);
    expect(probeFrom({ probeStart: 30, safeZ: 15 })).toBe(15);
  });

  it('keeps its values as in kerf-cam', () => {
    expect(camRs).toMatch(new RegExp(`pub const MIN_PROBE_START: f64 = ${MIN_PROBE_START}\\.0;`));
    expect(gcodeRs).toMatch(new RegExp(`const PROBE_MAX: f64 = ${PROBE_MAX}\\.0;`));
  });
});

describe('listFindings', () => {
  it('shows the pierces without probing as one amber line, faults stay red', () => {
    const findings = [
      ...checkProgram(readProgram(FILE_WITHOUT_PROBE), null).findings,
      { level: 'error' as const, text: 'Bogen ohne Mittelpunkt', line: 40 },
    ];
    const listed = listFindings(findings);
    const unprobed = listed.filter((f) => f.text.startsWith('12 Zündungen ohne Antasten'));
    expect(unprobed).toHaveLength(1);
    expect(unprobed[0]).toMatchObject({ tone: 'warn', line: 7 });
    expect(listed.find((f) => f.line === 40)).toMatchObject({ tone: 'bad', text: 'Bogen ohne Mittelpunkt' });
    expect(listed.filter((f) => f.tone === 'bad')).toHaveLength(1);
  });
});
