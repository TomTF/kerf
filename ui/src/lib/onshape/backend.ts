/**
 * The way to Onshape: the app core (src-tauri/src/onshape.rs), which has the key. A browser has
 * none, so the web demo only says where it is; `?onshape=…` puts a stand-in there for tests and
 * screenshots (mock.ts), on this computer only.
 */
import { invoke } from '@tauri-apps/api/core';
import type { StudioPart, StudioSketch } from '../cam/types';
import { isTauri } from '../backend';
import { createMockOnshape } from './mock';

/** As `Kind` in crates/kerf-onshape, and what src-tauri/src/onshape.rs adds. */
export type FailureKind = 'key' | 'access' | 'limit' | 'busy' | 'offline' | 'timeout' | 'gone' | 'server' | 'store';
export interface Failure {
  kind: FailureKind;
  /** The server's own words, may be empty. */
  detail: string;
}

const KINDS: FailureKind[] = ['key', 'access', 'limit', 'busy', 'offline', 'timeout', 'gone', 'server', 'store'];

/** What a rejected call holds, whatever it was thrown as. */
export function failureOf(e: unknown): Failure {
  if (e && typeof e === 'object' && 'kind' in e && KINDS.includes(e.kind as FailureKind)) return { kind: e.kind as FailureKind, detail: 'detail' in e && typeof e.detail === 'string' ? e.detail : '' };
  return { kind: 'server', detail: e instanceof Error ? e.message : typeof e === 'string' ? e : '' };
}

/** An answer, and how many calls of the yearly allowance it took. */
export interface Answer<T> {
  calls: number;
  value: T;
}
export interface Doc {
  id: string;
  name: string;
  workspace: string;
  /** ISO date, may be empty. */
  modified: string;
  /** Where Onshape has its picture; the address changes with the picture. */
  picture: string | null;
}
export interface Page {
  documents: Doc[];
  more: boolean;
}
/** A state of a document: workspace, version or microversion. */
export interface DocState {
  kind: 'w' | 'v' | 'm';
  id: string;
}
export interface Tab {
  id: string;
  name: string;
  picture: string | null;
}
export interface Tabs {
  /** The document's name, if it had to be asked for. */
  document: string | null;
  at: DocState;
  tabs: Tab[];
}

export interface OnshapeBackend {
  /** The last characters of the stored key, null without one. */
  key(): Promise<string | null>;
  /** Tests a key by asking for the documents, and stores it once it is accepted. */
  connect(access: string, secret: string): Promise<Answer<Page>>;
  forget(): Promise<void>;
  documents(find: string, from: number): Promise<Answer<Page>>;
  /** The Part Studios; without a state those of the workspace the document opens in. */
  tabs(document: string, at: DocState | null): Promise<Answer<Tabs>>;
  /** The parts of a Part Studio; not fetched again as long as nothing changed there. */
  studio(document: string, at: DocState, tab: string): Promise<Answer<StudioPart[]>>;
  sketches(document: string, at: DocState, tab: string): Promise<Answer<StudioSketch[]>>;
  /** The picture at an address Onshape gave, as a data URL; null if it is none. */
  picture(address: string): Promise<Answer<string | null>>;
}

const core: OnshapeBackend = {
  key: () => invoke('onshape_key'),
  connect: (access, secret) => invoke('onshape_connect', { access, secret }),
  forget: () => invoke('onshape_forget'),
  documents: (find, from) => invoke('onshape_documents', { find, from }),
  tabs: (document, at) => invoke('onshape_tabs', { document, at }),
  studio: (document, at, tab) => invoke('onshape_studio', { document, at, tab }),
  sketches: (document, at, tab) => invoke('onshape_sketches', { document, at, tab }),
  picture: (address) => invoke('onshape_picture', { address }),
};

/** Never on a published page: the stand-in shows fields for a key, and nobody should type a real one into a web page. */
const here = typeof location !== 'undefined' && ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
const staged = here ? new URLSearchParams(location.search).get('onshape') : null;

/** Null: this Kerf has no way to Onshape (the web demo). */
export const onshapeBackend: OnshapeBackend | null = isTauri ? core : staged === null ? null : createMockOnshape(staged);
