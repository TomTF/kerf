/**
 * The way to the providers: the app core (src-tauri/src/ai.rs), which has the keys. A browser has
 * none, so the web demo knows nothing of the support; `?ai=…` puts a stand-in there for tests and
 * screenshots (mock.ts), on this computer only.
 */
import { invoke } from '@tauri-apps/api/core';
import { isTauri } from '../backend';
import { createMockAssist } from './mock';

/** As `Provider` in crates/kerf-ai. */
export type Provider = 'anthropic' | 'openai' | 'google' | 'xai' | 'other' | 'local';
export const PROVIDERS: Provider[] = ['anthropic', 'openai', 'google', 'xai', 'other', 'local'];

export interface Model {
  id: string;
  name: string;
}

/** As `Kind` in crates/kerf-ai, and what src-tauri/src/ai.rs adds. */
export type FailureKind = 'key' | 'credit' | 'busy' | 'offline' | 'timeout' | 'refused' | 'unfinished' | 'model' | 'address' | 'photo' | 'server' | 'store' | 'cancelled';
export interface Failure {
  kind: FailureKind;
  /** The server's own words, may be empty. */
  detail: string;
}

/** What a rejected call holds, whatever it was thrown as. */
export function failureOf(e: unknown): Failure {
  if (e && typeof e === 'object' && 'kind' in e && typeof e.kind === 'string') return { kind: e.kind as FailureKind, detail: 'detail' in e && typeof e.detail === 'string' ? e.detail : '' };
  return { kind: 'server', detail: e instanceof Error ? e.message : String(e) };
}

export interface AssistBackend {
  /** The last characters of each key stored, by provider. */
  keys(addresses: Partial<Record<Provider, string>>): Promise<Partial<Record<Provider, string>>>;
  /** The models; tests the key too, and stores a new one once it is accepted. */
  models(provider: Provider, address: string | null, key: string | null): Promise<Model[]>;
  removeKey(provider: Provider, address: string | null): Promise<void>;
  ask(provider: Provider, address: string | null, question: { model: string; system: string; text: string; schema: unknown; /** A JPEG in base64. */ photo?: string }): Promise<string>;
  /** Calls off the question in progress. */
  cancel(): Promise<void>;
}

const core: AssistBackend = {
  keys: (addresses) => invoke('ai_keys', { addresses }),
  models: (provider, address, key) => invoke('ai_models', { provider, address, key }),
  removeKey: (provider, address) => invoke('ai_remove_key', { provider, address }),
  ask: (provider, address, question) => invoke('ai_ask', { provider, address, question }),
  cancel: () => invoke('ai_cancel'),
};

/**
 * Never on a published page, whatever its address says: the stand-in shows a field for a key, and
 * nobody should type a real one into a web page.
 */
const here = typeof location !== 'undefined' && ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
export const staged = here ? new URLSearchParams(location.search).get('ai') : null;

/** Null: this Kerf has no AI support, and says nothing of it. */
export const assistBackend: AssistBackend | null = isTauri ? core : staged === null ? null : createMockAssist(staged);
