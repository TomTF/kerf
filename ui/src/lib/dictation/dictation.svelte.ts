/**
 * Dictation: the voice typing of Windows writes into the field with the cursor (src-tauri/src/dictate.rs).
 * Offered only where Windows can do it and a microphone is there; one plugged in later counts too.
 *
 * The recognition a browser brings along is no way: in the window of a desktop app it only gives
 * empty texts.
 */
import { invoke } from '@tauri-apps/api/core';
import { staged } from '../assist/backend';
import { isTauri } from '../backend';
import { m } from '../i18n/i18n.svelte';
import { notice } from '../notice.svelte';

/** Opens the voice typing, or ends it; false if there is none. */
type Dictate = () => Promise<boolean>;

const windows = typeof navigator !== 'undefined' && navigator.userAgent.includes('Windows');
/** Null: nothing here can take dictation. In the browser tests `window.kerfDictate` plays Windows. */
const way: Dictate | null = isTauri
  ? windows ? () => invoke<boolean>('dictate') : null
  : staged === null ? null : async () => (window as { kerfDictate?: () => boolean }).kerfDictate?.() ?? false;

/** Whether a microphone is among the devices. That one is there is told without asking for it. */
export async function hasMicrophone(devices: Pick<MediaDevices, 'enumerateDevices'> | undefined): Promise<boolean> {
  try {
    return (await devices?.enumerateDevices())?.some((d) => d.kind === 'audioinput') ?? false;
  } catch {
    return false;
  }
}

class Dictation {
  /** Show the button. */
  available = $state(false);

  constructor() {
    if (!way || typeof navigator === 'undefined') return;
    const look = async () => (this.available = await hasMicrophone(navigator.mediaDevices));
    navigator.mediaDevices?.addEventListener('devicechange', look);
    void look();
  }

  /** Into `field`, where its cursor is. */
  async into(field: HTMLElement | null | undefined) {
    if (!way || !field) return;
    field.focus({ preventScroll: true });
    if (!(await way().catch(() => false))) notice.show(m().assist.dictateFailed, null, 'warn');
  }
}

export const dictation = new Dictation();
