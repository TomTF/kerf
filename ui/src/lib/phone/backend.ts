/**
 * The way to the phone: the app core serves the page it opens (src-tauri/src/phone.rs). A browser
 * cannot serve anything, so the web demo knows nothing of it; beside the stand-in for the AI
 * support (`?ai=…`) there is one here too, for tests and screenshots.
 */
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { staged } from '../assist/backend';
import { isTauri } from '../backend';
import { createMockPhone } from './mock';

export interface Link {
  /** For the eye: address and port, without the key. */
  address: string;
  /** The dark squares as SVG path in a square of `size` units. */
  qr: { size: number; path: string };
}

/** As `Event` in crates/kerf-phone. `photo`: a JPEG in base64. */
export type PhoneEvent = { kind: 'seen' } | { kind: 'sent'; photo: string | null; text: string };

export interface PhoneBackend {
  /** Serves the page and says where; null without a network. */
  link(): Promise<Link | null>;
  /** Serves the page if a phone is paired, and says whether one is. */
  resume(): Promise<boolean>;
  /** The QR code is put away: without a paired phone the page goes too. */
  hide(): Promise<void>;
  stop(): Promise<void>;
  forget(): Promise<void>;
  listen(on: (e: PhoneEvent) => void): void;
}

const core: PhoneBackend = {
  link: () => invoke('phone_link'),
  resume: () => invoke('phone_resume'),
  hide: () => invoke('phone_hide'),
  stop: () => invoke('phone_stop'),
  forget: () => invoke('phone_forget'),
  listen: (on) => void listen<PhoneEvent>('phone://event', (e) => on(e.payload)),
};

export const phoneBackend: PhoneBackend | null = isTauri ? core : staged === null ? null : createMockPhone();
