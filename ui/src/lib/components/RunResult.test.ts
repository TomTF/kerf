// The result box after a job run, the card of an interrupted job and the empty job panel, rendered
// as HTML (svelte/server), in both languages.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
import InterruptedCard from './InterruptedCard.svelte';
import JobPanel from './JobPanel.svelte';
import RunResult from './RunResult.svelte';
import { locale } from '../i18n/i18n.svelte';
import { runOutcome } from '../job/run';
import { readProgram } from '../job/program';
import { PLATE_WITH_HOLE } from '../job/fixtures';
import type { Interruption } from '../phase';
import { machine } from '../machine.svelte';

afterEach(() => {
  locale.lang = 'de';
});

describe('result box', () => {
  const done = () =>
    runOutcome({ end: 'done', note: { kind: 'done' }, program: readProgram(PLATE_WITH_HOLE), full: null, resumedAt: 0, line: 35 })!;

  it('says how the run ended, in either language', () => {
    expect(render(RunResult, { props: { outcome: done() } }).body).toContain('2 Konturen geschnitten');
    locale.lang = 'en';
    const { body } = render(RunResult, { props: { outcome: done() } });
    expect(body).toContain('Done');
    expect(body).toContain('2 contours cut');
  });
});

describe('interrupted card', () => {
  const at = new Date(2026, 11, 17, 18, 5).getTime();
  const stop: Interruption = {
    contour: 7,
    from: 7,
    total: 27,
    index: 6,
    alarm: false,
    stopped: true,
    reason: null,
    at,
    home: false,
    homedAfter: null,
    elsewhere: null,
    lock: null,
  };
  /** The start box in it reads `?confirm` from the address (browser preview). */
  function card(i: Interruption): string {
    vi.stubGlobal('location', { search: '' });
    try {
      return render(InterruptedCard, { props: { i, onsimulate: () => {} } }).body;
    } finally {
      vi.unstubAllGlobals();
    }
  }
  /** Labels of the blue main buttons, not the locked resume button. */
  const primaries = (body: string) =>
    [...body.matchAll(/<button[^>]*class="btn primary [^"]*"[^>]*>([\s\S]*?)<\/button>/g)]
      .filter(([tag]) => !/\blocked\b/.test(tag!.slice(0, tag!.indexOf('>'))))
      .map(([, inner]) => inner!.replace(/<[^>]*>/g, '').trim());
  const lockedButton = (body: string) => /<button[^>]*class="[^"]*\blocked\b[^"]*"[^>]*>/.exec(body)?.[0] ?? null;

  it('after Stopp: where it stopped, what stays, going on as the main button', () => {
    const body = card(stop);
    expect(body).toContain('Unterbrochen');
    expect(body).toContain('Bei Kontur 7 von 27');
    expect(body).toContain('Stopp 18:05');
    expect(body).toContain('6 Konturen sind geschnitten, 21 fehlen noch.');
    expect(body).toContain('Bleibt für die Fortsetzung');
    expect(body).toContain('Blech und Ecke links vorne');
    expect(body).toContain('Ab Kontur 7 fortsetzen');
    expect(body).toContain('Andere Kontur wählen');
    expect(body).toContain('Job beenden …');
    expect(lockedButton(body)).toBeNull();
  });

  it('after an alarm: red, the homing first, going on locked with the reason', () => {
    locale.lang = 'en';
    const body = card({ ...stop, alarm: true, stopped: false, reason: 'Limit switch X triggered · Plasma is off', home: true, lock: 'home' });
    expect(body).toContain('Alarm · Interrupted');
    expect(body).toContain('Alarm 18:05');
    expect(body).toContain('Stopped at contour 7 of 27');
    expect(body).toContain('Limit switch X triggered · Plasma is off');
    // What stays, in one line: the homing needs the room.
    expect(body).toContain('sheet, corner, job and cut data');
    expect(body).not.toContain('Do not move the sheet');
    expect(body).toContain('Afterwards the corner fits as before.');
    expect(body).toContain('From contour 7');
    expect(body).toContain('run homing first');
    expect(lockedButton(body)).toContain('disabled');
    expect(body).toContain('End job …');
    expect(body).not.toMatch(/Kontur|Referenzfahrt|Unterbrochen|Blech|pierce/);
  });

  it('stopped on another machine: says where, going on locked, the footer discards the record', () => {
    const body = card({ ...stop, elsewhere: { kind: 'simulator' }, lock: 'elsewhere' });
    expect(body).toContain('Unterbrochen am Simulator');
    expect(body).toContain('Fortsetzen geht nur dort.');
    expect(body).toContain('andere Maschine');
    expect(lockedButton(body)).toContain('disabled');
    expect(body).not.toContain('Andere Kontur wählen');
    expect(body).toContain('Eintrag verwerfen …');
    expect(body).not.toContain('Job beenden …');
    locale.lang = 'en';
    const en = card({ ...stop, elsewhere: { kind: 'controller', url: 'ws://192.168.0.190/' }, lock: 'elsewhere' });
    expect(en).toContain('Interrupted on the controller 192.168.0.190');
    expect(en).toContain('Discard record …');
  });

  it('while the controller is locked offers "Entsperren", the main button while a switch is pressed', () => {
    machine.status = {
      state: { kind: 'alarm' },
      mpos: { x: 0, y: 0, z: 0 },
      wpos: null,
      wco: null,
      feed: 0,
      spindle: 0,
      pins: { limitX: false, limitY: false, limitZ: false, probe: false, toolsetter: false, door: false, hold: false, reset: false, cycleStart: false },
      overrides: null,
      sd: null,
    };
    try {
      const body = card({ ...stop, alarm: true, stopped: false, home: true, lock: 'home' });
      expect(body).toContain('>Entsperren<');
      expect(body).toContain('Nur zum Wegfahren vom Endschalter, danach Referenzfahrt.');
      // Picking another contour and what going on does wait for the homing.
      expect(body).not.toContain('Andere Kontur wählen');
      expect(body).not.toContain('Fährt zur Kontur');
      // Locked without a switch pressed: the homing works from there and is the main button.
      expect(primaries(body)).toEqual(['Referenzfahrt']);

      // A switch still pressed: "Entsperren" is the main button, the homing waits; the reason is not repeated.
      machine.status = { ...machine.status, pins: { ...machine.status.pins, limitX: true } };
      const pressed = card({ ...stop, alarm: true, stopped: false, reason: 'Endschalter X ausgelöst · Plasma ist aus', home: true, lock: 'home' });
      expect(primaries(pressed)).toEqual(['Entsperren']);
      expect(pressed).toContain('Erst entsperren und vom Schalter wegfahren.');
      expect(pressed).not.toContain('Verkabelung');

      // Unlocked: the homing is still to do and the main button, "Entsperren" goes.
      machine.status = { ...machine.status, state: { kind: 'idle' }, pins: { ...machine.status.pins, limitX: false } };
      const unlocked = card({ ...stop, alarm: true, stopped: false, home: true, lock: 'home' });
      expect(unlocked).not.toContain('Entsperren');
      expect(primaries(unlocked)).toEqual(['Referenzfahrt']);
    } finally {
      machine.status = null;
    }
  });
});

describe('job panel without a job', () => {
  const panel = { onsimulate: () => {} };

  it('speaks English', () => {
    // The panel reads `?confirm` from the address (browser preview).
    vi.stubGlobal('location', { search: '' });
    locale.lang = 'en';
    const { body } = render(JobPanel, { props: panel });
    vi.unstubAllGlobals();
    // Only a calm pointer to step 2: loading is in "Ablauf", not repeated here.
    expect(body).toContain('No job loaded yet – step 2 on the left');
    expect(body).not.toContain('<button');
    expect(body).not.toMatch(/Noch kein Job|öffnen|Fusion/);
  });
});
