/**
 * The way to the backup files: the app core (src-tauri/src/backup.rs). A browser has none, the web
 * demo saves a file by hand; `?backup=…` puts a stand-in there for tests and screenshots.
 */
import { invoke } from '@tauri-apps/api/core';
import { isTauri } from '../in-app';
import type { Head } from './file';
import { createMockBackup } from './mock';

/** As `State` in backup.rs. */
export interface Folder {
  dir: string;
  /** Where it goes while `dir` cannot be reached. */
  instead: string | null;
  cloud: string | null;
  same_disk: boolean;
  /** The newest of this computer, and the newest in `dir`. */
  last: Head | null;
  there: Head | null;
}
export interface Place {
  path: string;
  cloud: string | null;
  /** What Windows calls the drive, and whether it is a stick. */
  name: string;
  stick: boolean;
}
export type Copy = Head & { path: string };
export interface Made {
  written: boolean;
  /** How many parts the library had, and has: many are gone, so no old file is cleared away. */
  shrunk: [number, number] | null;
}

export interface BackupBackend {
  state(): Promise<Folder>;
  make(force: boolean): Promise<Made>;
  places(): Promise<Place[]>;
  move(dir: string): Promise<void>;
  list(): Promise<Copy[]>;
  read(path: string): Promise<string>;
}

const core: BackupBackend = {
  state: () => invoke('backup_state', { ahead: -new Date().getTimezoneOffset() }),
  make: (force) => invoke('backup_make', { force }),
  places: () => invoke('backup_places'),
  move: (dir) => invoke('backup_move', { dir }),
  list: () => invoke('backup_list'),
  read: (path) => invoke('backup_read', { path }),
};

const how = isTauri || typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('backup');
export const backupBackend: BackupBackend | null = isTauri ? core : how !== null && how !== 'web' ? createMockBackup(how) : null;
