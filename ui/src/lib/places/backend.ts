/**
 * The way to folders and FTP servers: the app core (src-tauri/src/places.rs). A browser has none,
 * there a file is chosen in its own window; `?places=…` puts a stand-in there for tests and
 * screenshots (mock.ts), on this computer only.
 */
import { Channel, invoke } from '@tauri-apps/api/core';
import { isTauri } from '../in-app';
import { createMockPlaces } from './mock';

/** As `Kind` in crates/kerf-ftp, and what src-tauri/src/places.rs adds. */
const KINDS = ['address', 'sftp', 'offline', 'timeout', 'plain', 'cert', 'changed', 'login', 'gone', 'large', 'stopped', 'server', 'away', 'denied', 'store'] as const;
export type FailureKind = (typeof KINDS)[number];
export interface Failure {
  kind: FailureKind;
  /** The server's own words, may be empty; of `cert` and `changed` the fingerprint. */
  detail: string;
}

/** What a rejected call holds, whatever it was thrown as. */
export function failureOf(e: unknown): Failure {
  if (e && typeof e === 'object' && 'kind' in e && KINDS.includes(e.kind as FailureKind)) return { kind: e.kind as FailureKind, detail: 'detail' in e && typeof e.detail === 'string' ? e.detail : '' };
  return { kind: 'server', detail: e instanceof Error ? e.message : typeof e === 'string' ? e : '' };
}

/** A folder or file: of the server `ftp` (its id), or of this computer. `path` is whole; empty: where a server starts. */
export interface At {
  ftp: string | null;
  path: string;
}
export interface Item {
  name: string;
  size: number;
  /** Milliseconds since 1970. */
  modified: number | null;
  /** Only in the cloud: reading it fetches it first. */
  cloud: boolean;
}
export interface Listing {
  path: string;
  folders: string[];
  files: Item[];
  /** What Kerf does not open, counted by its ending. */
  others: Record<string, number>;
}
export type Found = Item & { folder: string };
/** A folder to start from. */
export interface Spot {
  kind: 'downloads' | 'desktop' | 'documents' | 'onedrive' | 'google' | 'drive' | 'stick';
  path: string;
  /** The folder's or drive's own name. */
  name: string;
}
export interface Login {
  address: string;
  user: string;
  password: string;
  /** Without encryption, as the operator agreed. */
  plain: boolean;
  /** The certificate the operator took, by its fingerprint. */
  cert: string | null;
}

export interface PlacesBackend {
  /** What the stand-in begins with, as it would have been saved. */
  seed?: string;
  spots(): Promise<Spot[]>;
  /** Slower: Windows names its drives. */
  drives(): Promise<Spot[]>;
  list(at: At): Promise<Listing>;
  find(path: string, words: string, task: string): Promise<Found[]>;
  /** `keep`: a copy stays for the time its place is away. `on` hears how much is here (bytes). */
  read(at: At, task: string, keep: boolean, on: (n: number) => void): Promise<ArrayBuffer>;
  stop(task: string): void;
  /** The copy of a file opened before. */
  kept(at: At): Promise<ArrayBuffer>;
  /** The picture of a model in that state, a data URL; `picture` puts it there. */
  picture(at: At, state: string, picture?: string): Promise<string | null>;
  /** Tries a server and stores it once it lets Kerf in; true if the way is encrypted. */
  connect(id: string, server: Login): Promise<boolean>;
  forget(id: string): Promise<void>;
}

const core: PlacesBackend = {
  spots: () => invoke('place_spots'),
  drives: () => invoke('place_drives'),
  list: (at) => invoke('place_list', { at }),
  find: (path, words, task) => invoke('place_find', { path, words, task }),
  read: (at, task, keep, heard) => {
    const on = new Channel<number>();
    on.onmessage = heard;
    return invoke('place_read', { at, task, keep, on });
  },
  stop: (task) => void invoke('place_stop', { task }),
  kept: (at) => invoke('place_kept', { at }),
  picture: (at, state, picture) => invoke('place_picture', { at, state, picture: picture ?? null }),
  connect: (id, server) => invoke('ftp_connect', { id, server }),
  forget: (id) => invoke('ftp_forget', { id }),
};

/** Never on a published page: the stand-in shows a field for a password. */
const here = typeof location !== 'undefined' && ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
const asked = here ? new URLSearchParams(location.search) : null;
const staged = asked?.get('places') ?? (asked?.has('onshape') || asked?.has('phone') ? 'none' : null);

/** Null: this Kerf has only the window of the browser to choose a file (the web demo). */
export const placesBackend: PlacesBackend | null = isTauri ? core : staged === null ? null : createMockPlaces(staged);
