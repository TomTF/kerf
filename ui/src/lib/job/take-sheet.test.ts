// "Prüfen und an die Maschine": the sheet becomes the job, against a fake sheet.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MachineBackend } from '../backend/types';
import { PLATE_WITH_HOLE } from './fixtures';

const fakePlate = vi.hoisted(() => ({
  planned: null as { gcode: string; warnings: string[]; toolpaths: unknown[] } | { error: string } | null,
  blocker: null as string | null,
  needsAck: false,
  fingerprint: 'k1',
  jobName: 'Kerf Baustahl 3 mm',
}));

vi.mock('../cam/plate.svelte', () => ({ plate: fakePlate }));

vi.mock('../backend', () => {
  const backend: MachineBackend = {
    async setLanguage() {},
    async connect() {
      return { session: 1, url: 'ws://127.0.0.1:9000/', name: null };
    },
    async disconnect() {
      return false;
    },
    async send() {},
    async realtime() {},
    async onEvent() {
      return () => {};
    },
    async jobStart() {},
    async sdReady() {
      return false;
    },
    async scan() {
      return [];
    },
    async onJobEvent() {
      return () => {};
    },
  };
  return { backend, isTauri: false };
});

async function fresh() {
  vi.resetModules();
  const { job } = await import('./job.svelte');
  const sheet = await import('./take-sheet');
  return { job, ...sheet };
}

beforeEach(() => {
  fakePlate.planned = { gcode: PLATE_WITH_HOLE, warnings: [], toolpaths: [] };
  fakePlate.blocker = null;
  fakePlate.needsAck = false;
  fakePlate.fingerprint = 'k1';
});

describe('takeSheet', () => {
  it('loads the plan and keeps the sheet state it came from', async () => {
    const { job, takeSheet, sheetStep } = await fresh();
    expect(sheetStep()).toEqual({ kind: 'load' });
    expect(takeSheet()).toBe(true);
    expect(job.name).toBe('Kerf Baustahl 3 mm.nc');
    expect(job.text).toBe(PLATE_WITH_HOLE);
    expect(job.origin).toEqual({ kind: 'sheet', key: 'k1' });
    // This state is at the machine now: the button only goes there.
    expect(sheetStep()).toEqual({ kind: 'open' });
    fakePlate.fingerprint = 'k2';
    expect(sheetStep()).toEqual({ kind: 'load' });
  });

  it('is refused while warnings wait to be seen, or the sheet makes no job', async () => {
    const { job, takeSheet, sheetReason } = await fresh();
    fakePlate.needsAck = true;
    expect(sheetReason()).toBe('Hinweise erst bestätigen');
    expect(takeSheet()).toBe(false);
    fakePlate.needsAck = false;
    fakePlate.planned = { error: 'Kontur offen' };
    expect(sheetReason()).toBe('Kontur offen');
    expect(takeSheet()).toBe(false);
    fakePlate.planned = null;
    fakePlate.blocker = 'Noch keine Teile auf der Tafel';
    expect(sheetReason()).toBe('Noch keine Teile auf der Tafel');
    expect(takeSheet()).toBe(false);
    expect(job.name).toBeNull();
  });

  it('is refused while a job runs', async () => {
    const { job, takeSheet, sheetReason } = await fresh();
    job.load('Fusion.nc', PLATE_WITH_HOLE);
    job.run = 'running';
    expect(sheetReason()).toBe('An der Maschine läuft gerade ein Job');
    expect(takeSheet()).toBe(false);
    expect(job.name).toBe('Fusion.nc');
  });

  it('asks before a rest job or a file goes', async () => {
    const { job, takeSheet, sheetStep } = await fresh();
    job.load('Fusion.nc', `${PLATE_WITH_HOLE}\n`);
    expect(sheetStep()).toMatchObject({ kind: 'ask', question: expect.stringContaining('„Fusion.nc“ aus einer Datei') });
    takeSheet();
    expect(job.resumeFrom(1)).toBeNull();
    // The same sheet state: the rest job stays, the button only goes to the machine.
    expect(sheetStep()).toEqual({ kind: 'open' });
    fakePlate.fingerprint = 'k2';
    fakePlate.planned = { gcode: `${PLATE_WITH_HOLE}(neu)\n`, warnings: [], toolpaths: [] };
    expect(sheetStep()).toEqual({ kind: 'ask', question: 'Die Fortsetzung ab Kontur 2 verwerfen und die Tafel laden?' });
  });
});
