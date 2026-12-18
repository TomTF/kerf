import { describe, expect, it, vi } from 'vitest';
import { guardReload, isReloadKey } from './reload-guard';

const key = (k: string, mods: { ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean } = {}) => ({ key: k, ctrlKey: false, metaKey: false, ...mods });

/** A window that only collects its listeners. */
function fakeWindow() {
  const listeners = new Map<string, (e: unknown) => void>();
  const win = {
    addEventListener: (type: string, fn: (e: unknown) => void) => listeners.set(type, fn),
    removeEventListener: (type: string) => listeners.delete(type),
  } as unknown as Window;
  const fire = (type: string, e: object) => {
    const preventDefault = vi.fn();
    listeners.get(type)?.({ ...e, preventDefault });
    return preventDefault.mock.calls.length > 0;
  };
  return { win, fire, listeners };
}

describe('reload guard', () => {
  it('knows the reload keys', () => {
    expect(isReloadKey(key('F5'))).toBe(true);
    expect(isReloadKey(key('r', { ctrlKey: true }))).toBe(true);
    expect(isReloadKey(key('R', { ctrlKey: true, shiftKey: true }))).toBe(true);
    expect(isReloadKey(key('r', { metaKey: true }))).toBe(true);
    expect(isReloadKey(key('r'))).toBe(false);
    expect(isReloadKey(key('c', { ctrlKey: true }))).toBe(false);
    expect(isReloadKey(key('v', { ctrlKey: true }))).toBe(false);
  });

  it('blocks reload keys and the context menu, but not in text fields, and comes off again', () => {
    const { win, fire, listeners } = fakeWindow();
    const off = guardReload(win);
    expect(fire('keydown', key('F5'))).toBe(true);
    expect(fire('keydown', key('r', { ctrlKey: true }))).toBe(true);
    expect(fire('keydown', key('c', { ctrlKey: true }))).toBe(false);
    expect(fire('contextmenu', { target: { closest: () => null } })).toBe(true);
    expect(fire('contextmenu', { target: null })).toBe(true);
    // Inside a text field (closest finds one): copy and paste stay.
    expect(fire('contextmenu', { target: { closest: () => ({}) } })).toBe(false);
    off();
    expect(listeners.size).toBe(0);
  });
});
