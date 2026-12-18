import { describe, expect, it } from 'vitest';
import { STOP_KEY, readStopPoint, restoredStop, sameTarget, saveStopPoint, stopCause, type StopPoint } from './stop-point';

const point: StopPoint = {
  name: 'Teil.nc',
  text: 'G0 X1\nM3\nG1 X2\nM5',
  origin: { kind: 'file' },
  target: { kind: 'controller', url: 'ws://192.168.0.190/' },
  rotation: 1.5,
  wco: [5.853, 25.802, -15.8],
  homed: true,
  contour: 7,
  cause: 'alarm',
  note: { kind: 'alarm', code: 1 },
  limits: 'X',
  at: 1000,
};

function memory() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
    data,
  };
}

describe('stop point in the browser storage', () => {
  it('comes back as it was saved, and is gone once cleared', () => {
    const store = memory();
    expect(saveStopPoint(store, point)).toBe(true);
    expect(readStopPoint(store)).toEqual(point);
    saveStopPoint(store, null);
    expect(store.data.get(STOP_KEY)).toBe('');
    expect(readStopPoint(store)).toBeNull();
  });

  it('reads nothing it cannot trust', () => {
    const store = memory();
    const bads = [
      '{',
      'null',
      '[]',
      JSON.stringify({ ...point, contour: 0 }),
      JSON.stringify({ ...point, wco: [1, 2] }),
      JSON.stringify({ ...point, cause: 'x' }),
      JSON.stringify({ ...point, target: { kind: 'controller' } }),
      // A file job needs its text: nothing else can make it again.
      JSON.stringify({ ...point, text: '' }),
    ];
    for (const bad of bads) {
      store.setItem(STOP_KEY, bad);
      expect(readStopPoint(store), bad).toBeNull();
    }
    expect(readStopPoint(null)).toBeNull();
  });

  it('keeps a sheet job without its text: the sheet makes it again', () => {
    const store = memory();
    const sheet = { ...point, origin: { kind: 'sheet', key: 'abc' } } as const;
    saveStopPoint(store, sheet);
    expect(JSON.parse(store.data.get(STOP_KEY)!).text).toBe('');
    expect(readStopPoint(store)).toEqual({ ...sheet, text: '' });
  });

  it('works without a storage and with one that throws', () => {
    expect(saveStopPoint(null, point)).toBe(true);
    const broken = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('full'); } };
    expect(saveStopPoint(broken, point)).toBe(false);
    expect(readStopPoint(broken)).toBeNull();
  });

  it('leaves no older record behind when the storage is full', () => {
    const store = memory();
    saveStopPoint(store, { ...point, contour: 3 });
    const full = { ...store, setItem: () => { throw new Error('QuotaExceededError'); } };
    expect(saveStopPoint(full, point)).toBe(false);
    expect(store.data.has(STOP_KEY)).toBe(false);
    expect(readStopPoint(store)).toBeNull();
  });
});

describe('a stop point after a restart', () => {
  it('stays as it was when the run had ended', () => {
    expect(restoredStop(point, 5000)).toBe(point);
  });

  it('from a run still under way goes on from the contour that run started with, cause unknown', () => {
    const running = { ...point, cause: 'other' as const, note: null, limits: '', at: null };
    expect(restoredStop(running, 5000)).toEqual({ ...running, at: 5000 });
  });
});

describe('same machine', () => {
  it('is the simulator, or the controller at the same address however written', () => {
    const sim = { kind: 'simulator' } as const;
    const at = (url: string) => ({ kind: 'controller', url }) as const;
    expect(sameTarget(sim, sim)).toBe(true);
    expect(sameTarget(sim, at('ws://192.168.0.190/'))).toBe(false);
    expect(sameTarget(at('ws://192.168.0.190/'), at('ws://192.168.0.190:80/'))).toBe(true);
    expect(sameTarget(at('ws://192.168.0.190/'), at('ws://192.168.0.191/'))).toBe(false);
  });
});

describe('cause', () => {
  it('tells Stopp and an alarm from everything else', () => {
    expect(stopCause('cancelled')).toBe('stop');
    expect(stopCause('alarm')).toBe('alarm');
    expect(stopCause('lost')).toBe('other');
    expect(stopCause('rejected')).toBe('other');
  });
});
