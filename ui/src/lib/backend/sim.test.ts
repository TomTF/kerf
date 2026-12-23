import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadCamSync } from '../cam/wasm';
import { createSimBackend } from './sim';
import type { JobEvent, MachineEvent, MachineStatus, ThcStatus } from './types';

beforeAll(async () => {
  // The UI's tsconfig has no Node types, so the module name stays a value.
  const fs = 'node:fs';
  const { readFileSync } = (await import(/* @vite-ignore */ fs)) as { readFileSync: (u: URL) => Uint8Array<ArrayBuffer> };
  loadCamSync(readFileSync(new URL('../wasm/pkg/kerf_wasm_bg.wasm', import.meta.url)));
});
beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

async function connected() {
  const { machine, thc } = createSimBackend();
  const events: MachineEvent[] = [];
  const job: JobEvent[] = [];
  let status: MachineStatus | null = null;
  let thcStatus: ThcStatus | null = null;
  await machine.onEvent(({ event }) => {
    events.push(event);
    if (event.type === 'message' && event.value.type === 'status') status = event.value.value;
  });
  await machine.onJobEvent(({ event }) => void job.push(event));
  await thc.onEvent((e) => (thcStatus = e.status));
  await machine.connect({ kind: 'simulator' });
  await thc.connect({ kind: 'simulator' });
  return { machine, thc, events, job, at: () => status!, thcAt: () => thcStatus!, end: () => job.find((e) => e.type === 'end')?.value };
}

describe('the simulator in the browser', () => {
  it('drives a job along its path at its feed', async () => {
    const { machine, job, at, end } = await connected();
    vi.advanceTimersByTime(300);
    expect(at().state.kind).toBe('alarm');
    await machine.send('$X');
    await machine.jobStart(['G21 G90', 'G1 X100 F600', 'G1 Y50'], false, false);
    expect(job).toEqual([]);
    vi.advanceTimersByTime(5000);
    expect(at().state.kind).toBe('run');
    expect(at().mpos!.x).toBeGreaterThan(47);
    expect(at().mpos!.x).toBeLessThan(51);
    vi.advanceTimersByTime(7000);
    expect([at().mpos!.x, at().mpos!.y > 15]).toEqual([100, true]);
    expect(end()).toBeUndefined();
    vi.advanceTimersByTime(4000);
    expect([at().mpos!.x, at().mpos!.y, at().state.kind]).toEqual([100, 50, 'idle']);
    expect(end()).toEqual({ kind: 'done' });
    expect(job.filter((e) => e.type === 'progress')).toHaveLength(3);
  });

  it('keeps time when the browser lets the clock run only once a second', async () => {
    const { machine, at } = await connected();
    await machine.send('$X');
    await machine.jobStart(['G90 G1 X100 F600'], false, false);
    const now = performance.now();
    vi.spyOn(performance, 'now').mockReturnValue(now + 1000);
    vi.advanceTimersByTime(20);
    // The latest report may be 0.2 s old.
    expect(at().mpos!.x).toBeGreaterThan(7.5);
    vi.restoreAllMocks();
  });

  it('pauses, goes on and stops with the torch off', async () => {
    const { machine, events, at, end, thcAt } = await connected();
    await machine.send('$X');
    await machine.jobStart(['G90', 'M62 P0', 'M3 S1000', 'G1 X100 F600', 'M5'], false, false);
    vi.advanceTimersByTime(3000);
    const x = at().mpos!.x;
    expect(x).toBeGreaterThan(5);
    expect(thcAt().enable).toBe(true);
    await machine.realtime('feedHold');
    vi.advanceTimersByTime(1000);
    const held = at().mpos!.x;
    vi.advanceTimersByTime(1000);
    expect([at().state.kind, at().mpos!.x]).toEqual(['hold', held]);
    await machine.realtime('cycleStart');
    vi.advanceTimersByTime(1000);
    expect(at().mpos!.x).toBeGreaterThan(held + 5);
    await machine.realtime('reset');
    vi.advanceTimersByTime(300);
    expect(end()).toEqual({ kind: 'cancelled' });
    expect(events).toContainEqual({ type: 'message', value: { type: 'alarm', value: 3 } });
    expect(thcAt().enable).toBe(false);
  });

  it('ends a job at a line the controller refuses, and on an alarm', async () => {
    const a = await connected();
    await a.machine.send('$X');
    await a.machine.jobStart(['G90', 'G1 X10 F600', 'G5 X1'], false, false);
    vi.advanceTimersByTime(300);
    expect(a.end()).toEqual({ kind: 'rejected', index: 2, code: 20 });
    const b = await connected();
    await b.machine.send('$X');
    await b.machine.jobStart(['G90 G0 X5000'], false, false);
    vi.advanceTimersByTime(300);
    expect(b.end()).toEqual({ kind: 'alarm', code: 2 });
  });

  it('says that a browser reaches no machine', async () => {
    const { machine } = createSimBackend();
    await expect(machine.connect({ kind: 'controller', url: 'ws://192.168.0.190/' })).rejects.toThrow('Simulator');
    await expect(machine.send('$X')).rejects.toThrow();
  });
});
