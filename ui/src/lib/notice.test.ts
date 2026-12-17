import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { notice, NOTICE_MS } from './notice.svelte';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  notice.dismiss();
  vi.useRealTimers();
});

describe('notice', () => {
  it('shows one line and goes away on its own', () => {
    notice.show('Ring entfernt.');
    expect(notice.current).toMatchObject({ text: 'Ring entfernt.', action: null, tone: 'info' });
    vi.advanceTimersByTime(NOTICE_MS - 1);
    expect(notice.current).not.toBeNull();
    vi.advanceTimersByTime(1);
    expect(notice.current).toBeNull();
  });

  it('replaces the old notice, and the old timer leaves the new one alone', () => {
    notice.show('Erste');
    vi.advanceTimersByTime(NOTICE_MS - 100);
    notice.show('Zweite', null, 'warn');
    expect(notice.current).toMatchObject({ text: 'Zweite', tone: 'warn' });
    vi.advanceTimersByTime(200);
    expect(notice.current?.text).toBe('Zweite');
    vi.advanceTimersByTime(NOTICE_MS);
    expect(notice.current).toBeNull();
  });

  it('runs its action once and hides', () => {
    const run = vi.fn();
    notice.show('Ring entfernt.', { label: 'Rückgängig', run });
    notice.act();
    notice.act();
    expect(run).toHaveBeenCalledTimes(1);
    expect(notice.current).toBeNull();
  });

  it('runs the action of the notice on screen, not of one it replaced', () => {
    const first = vi.fn();
    const second = vi.fn();
    notice.show('Ring entfernt.', { label: 'Rückgängig', run: first });
    notice.show('2 Teile auf der Tafel.', { label: 'Zur Tafel', run: second });
    notice.act();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('dismisses only the notice with the given id', () => {
    notice.show('Erste');
    const old = notice.current!.id;
    notice.show('Zweite');
    notice.dismiss(old);
    expect(notice.current?.text).toBe('Zweite');
    notice.dismiss();
    expect(notice.current).toBeNull();
  });
});
