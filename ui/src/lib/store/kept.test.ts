// The files the app keeps everything in: the way there from the storage of the window, damaged
// ones, and what is not lost when Kerf is stopped before a file was written.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Kept } from './kept';

const local: Record<string, string> = {};
let full = false;
const storage = {
  getItem: (k: string) => local[k] ?? null,
  setItem: (k: string, v: string) => {
    if (full && k !== 'kerf.unwritten') throw new Error('QuotaExceededError');
    local[k] = v;
  },
  removeItem: (k: string) => void delete local[k],
};
vi.stubGlobal('localStorage', new Proxy(storage, { ownKeys: () => Object.keys(local), getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }) }));

/** The app core with files of its own. */
function core(items: Record<string, string> = {}, more: { moved?: boolean; broken?: string[]; older?: string[] } = {}) {
  const c = { files: { ...items }, fail: false, calls: [] as string[] };
  const send = (async (cmd: string, a: { items?: Record<string, string>; name?: string; value?: string }) => {
    c.calls.push(cmd);
    if (c.fail) throw new Error('disk');
    if (cmd === 'store_load') return { items: { ...c.files }, broken: [], older: [], moved: true, ...more };
    if (cmd === 'store_adopt') Object.assign(c.files, a.items);
    if (cmd === 'store_write') c.files[a.name!] = a.value!;
    if (cmd === 'store_remove') delete c.files[a.name!];
  }) as ConstructorParameters<typeof Kept>[0];
  return { c, send };
}

beforeEach(() => {
  for (const k of Object.keys(local)) delete local[k];
  full = false;
});

describe('kept', () => {
  it('takes what lay in the window into files, once, and leaves the old state there', async () => {
    Object.assign(local, { 'kerf.library': '[1]', other: 'x' });
    const { c, send } = core({}, { moved: false });
    const k = new Kept(send);
    await k.hydrate();
    expect(c.files).toEqual({ 'kerf.library': '[1]' });
    expect(k.getItem('kerf.library')).toBe('[1]');
    expect(local['kerf.library']).toBe('[1]');
    expect(k.trouble.failed).toBeNull();
  });

  it('goes on in the window when the files cannot be used, and writes them the next time', async () => {
    local['kerf.library'] = '[1]';
    const { c, send } = core();
    c.fail = true;
    const k = new Kept(send);
    await k.hydrate();
    expect(k.trouble.failed).toContain('disk');
    expect(k.getItem('kerf.library')).toBe('[1]');
    k.setItem('kerf.library', '[1,2]');
    c.fail = false;
    c.files['kerf.library'] = '[1]';
    const again = new Kept(send);
    await again.hydrate();
    await again.settled();
    expect(again.getItem('kerf.library')).toBe('[1,2]');
    expect(c.files['kerf.library']).toBe('[1,2]');
  });

  it('takes a change over whose file was not written any more', async () => {
    const { c, send } = core({ 'kerf.library': '[1]' });
    const k = new Kept(send);
    await k.hydrate();
    k.setItem('kerf.library', '[1,2]');
    // Stopped here: only the window has it.
    expect(c.files['kerf.library']).toBe('[1]');
    const next = new Kept(send);
    await next.hydrate();
    await next.settled();
    expect(next.getItem('kerf.library')).toBe('[1,2]');
    expect(c.files['kerf.library']).toBe('[1,2]');
    expect(local['kerf.unwritten']).toBeUndefined();
  });

  it('names a damaged file, and takes the state of the window for it where there is one', async () => {
    local['kerf.plate'] = '{}';
    const { c, send } = core({}, { broken: ['kerf.library', 'kerf.plate'] });
    const k = new Kept(send);
    await k.hydrate();
    await k.settled();
    expect(k.trouble.broken).toEqual(['kerf.library']);
    expect(k.getItem('kerf.library')).toBeNull();
    expect(c.files['kerf.plate']).toBe('{}');
  });

  it('keeps what is too large for the window in the file alone', async () => {
    const { c, send } = core();
    const k = new Kept(send);
    await k.hydrate();
    full = true;
    expect(() => k.setItem('kerf.library', 'large')).not.toThrow();
    await k.settled();
    expect(c.files['kerf.library']).toBe('large');
  });

  it('says when a file cannot be written, and tries again', async () => {
    const { c, send } = core();
    const k = new Kept(send);
    await k.hydrate();
    const failed = vi.fn();
    k.onfail = failed;
    c.fail = true;
    k.setItem('kerf.library', '[1]');
    await k.settled();
    expect(failed).toHaveBeenCalledOnce();
    c.fail = false;
    await k.settled();
    expect(c.files['kerf.library']).toBe('[1]');
  });
});
