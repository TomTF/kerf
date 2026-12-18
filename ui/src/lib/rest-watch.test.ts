import { describe, expect, it } from 'vitest';
import { RestWatch } from './rest-watch';

describe('rest watch', () => {
  it('needs three reports at rest in a row over 1.5 s', () => {
    const w = new RestWatch();
    expect(w.see({}, true, 0)).toBe(false);
    expect(w.see({}, true, 200)).toBe(false);
    expect(w.see({}, true, 400)).toBe(false); // three, but only 0.4 s
    expect(w.see({}, true, 1400)).toBe(false);
    expect(w.see({}, true, 1500)).toBe(true);
  });

  it('starts again after a report that moves (a pierce dwell between two cuts)', () => {
    const w = new RestWatch();
    w.see({}, true, 0);
    w.see({}, true, 1000);
    expect(w.see({}, false, 1200)).toBe(false);
    expect(w.see({}, true, 1600)).toBe(false);
    expect(w.see({}, true, 2000)).toBe(false);
    expect(w.see({}, true, 3100)).toBe(true);
  });

  it('counts the same report once', () => {
    const w = new RestWatch();
    const r = {};
    w.see(r, true, 0);
    w.see(r, true, 1000);
    expect(w.see(r, true, 2000)).toBe(false);
  });
});
