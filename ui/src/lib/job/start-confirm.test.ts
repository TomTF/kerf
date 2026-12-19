// The start confirmation: a start that waits for the THC set point must lose against "Abbrechen",
// leaving the panel and a machine that stops being ready.
import { describe, expect, it, vi } from 'vitest';
import { StartConfirm, type SetThenStart } from './start-confirm.svelte';

/** A THC that answers when `answer` is called; it then reports `reads` back. */
function slowThc(reads: number | undefined = 120) {
  let answer: (error: string | null) => void = () => {};
  const start = vi.fn();
  const o: SetThenStart = {
    target: 120,
    set: () => new Promise((done) => (answer = done)),
    readBack: () => reads,
    start,
  };
  return { o, start, answer: (error: string | null = null) => answer(error) };
}

describe('start confirmation', () => {
  it('starts once the THC took the set point', async () => {
    const c = new StartConfirm();
    c.ask();
    const thc = slowThc();
    const done = c.setThenStart(thc.o);
    expect(c.busy).toBe(true);
    thc.answer();
    await done;
    expect(thc.start).toHaveBeenCalledOnce();
    expect(c.open).toBe(false);
  });

  it('does not start after "Abbrechen" while the set point is on its way', async () => {
    const c = new StartConfirm();
    c.ask();
    const thc = slowThc();
    const done = c.setThenStart(thc.o);
    c.cancel();
    expect(c.busy).toBe(false);
    thc.answer();
    await done;
    expect(thc.start).not.toHaveBeenCalled();
    expect(c.open).toBe(false);
  });

  it('does not start when reopened meanwhile: the old wait is stale', async () => {
    const c = new StartConfirm();
    c.ask();
    const thc = slowThc();
    const done = c.setThenStart(thc.o);
    c.cancel();
    c.ask();
    thc.answer();
    await done;
    expect(thc.start).not.toHaveBeenCalled();
    expect(c.open).toBe(true);
    expect(c.busy).toBe(false);
  });

  it('closes, and drops a waiting start, when the machine stops being ready', async () => {
    const c = new StartConfirm();
    c.ask();
    c.follow(true);
    const thc = slowThc();
    const done = c.setThenStart(thc.o);
    c.follow(false); // alarm, hold or link lost
    expect(c.open).toBe(false);
    thc.answer();
    await done;
    expect(thc.start).not.toHaveBeenCalled();
  });

  it('opened by the preview before the machine is ready, it stays until it was ready once', () => {
    const c = new StartConfirm(true);
    c.follow(false);
    expect(c.open).toBe(true);
    c.follow(true);
    c.follow(false);
    expect(c.open).toBe(false);
  });

  it('shows why the set point was not taken, and does not start', async () => {
    const c = new StartConfirm();
    c.ask();
    const refused = slowThc();
    const first = c.setThenStart(refused.o);
    refused.answer('THC antwortet nicht');
    await first;
    expect(c.error).toBe('THC antwortet nicht');
    const wrong = slowThc(110);
    const second = c.setThenStart(wrong.o);
    wrong.answer();
    await second;
    expect(c.error).toBe('THC meldet 110,0 V zurück');
    expect(refused.start).not.toHaveBeenCalled();
    expect(wrong.start).not.toHaveBeenCalled();
    expect(c.open).toBe(true);
  });

  it('the plain start goes only while open', () => {
    const c = new StartConfirm();
    const run = vi.fn();
    c.start(run);
    expect(run).not.toHaveBeenCalled();
    c.ask();
    c.start(run);
    expect(run).toHaveBeenCalledOnce();
  });
});

describe('start confirmation with a tick', () => {
  it('does not start without the tick, also not after the wait for the THC', async () => {
    const c = new StartConfirm();
    c.ask();
    c.needTick = true;
    const run = vi.fn();
    c.start(run);
    expect(run).not.toHaveBeenCalled();
    expect(c.open).toBe(true);
    const thc = slowThc();
    c.ticked = true;
    const done = c.setThenStart(thc.o);
    c.ticked = false;
    thc.answer();
    await done;
    expect(thc.start).not.toHaveBeenCalled();
    expect(c.open).toBe(true);
    c.ticked = true;
    c.start(run);
    expect(run).toHaveBeenCalledOnce();
  });
});
