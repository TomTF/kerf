import { describe, expect, it } from 'vitest';
import { hasMicrophone } from './dictation.svelte';

const devices = (...kinds: string[]) => ({ enumerateDevices: async () => kinds.map((kind) => ({ kind }) as MediaDeviceInfo) });

describe('hasMicrophone', () => {
  it('only a microphone counts, not a loudspeaker or a camera', async () => {
    expect(await hasMicrophone(devices('audiooutput', 'videoinput'))).toBe(false);
    expect(await hasMicrophone(devices('audiooutput', 'audioinput'))).toBe(true);
    expect(await hasMicrophone(devices())).toBe(false);
  });

  it('is no where nothing can be asked, or the question fails', async () => {
    expect(await hasMicrophone(undefined)).toBe(false);
    expect(await hasMicrophone({ enumerateDevices: () => Promise.reject(new Error('blocked')) })).toBe(false);
  });
});
