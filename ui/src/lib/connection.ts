// Connection logic that the views share: the remembered target, the plain-German texts for the
// header chip, the start card and the loss banner, and what may be sent right after connecting.
import type { Device, MachineState, MachineStatus, Target } from './backend/types';

/** Address of the last real controller (kept from before the target kind was remembered). */
export const URL_KEY = 'kerf.controllerUrl';
/** `simulator` or `controller`: what Kerf connected to last. */
export const KIND_KEY = 'kerf.lastTarget';
/** FluidNC's address in a fresh install, shown until another one was used. */
export const DEFAULT_URL = 'ws://192.168.0.190/';

export interface KeyStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** The browser storage, or null where there is none (private mode, tests). */
export function storage(): KeyStore | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function read(store: KeyStore | null, key: string): string {
  try {
    return store?.getItem(key) ?? '';
  } catch {
    return '';
  }
}

/** Address of the last real controller, '' if none was used yet. */
export function readSavedUrl(store: KeyStore | null): string {
  return read(store, URL_KEY);
}

/** What to connect to at start. Before the kind was stored only a URL was: that means the controller. */
export function readLastTarget(store: KeyStore | null): Target | null {
  const kind = read(store, KIND_KEY);
  const url = readSavedUrl(store);
  if (kind === 'simulator') return { kind: 'simulator' };
  if ((kind === 'controller' || kind === '') && url) return { kind: 'controller', url };
  return null;
}

export function saveLastTarget(store: KeyStore | null, target: Target) {
  try {
    store?.setItem(KIND_KEY, target.kind);
    if (target.kind === 'controller') store?.setItem(URL_KEY, target.url);
  } catch {
    // No storage: Kerf simply starts without connecting.
  }
}

/** `ws://192.168.0.190/` → `192.168.0.190`; anything else unchanged. */
export function hostOf(url: string): string {
  const m = /^wss?:\/\/([^/]+)/i.exec(url.trim());
  return m ? m[1]! : url.trim();
}

/** Same controller, however the address was written. */
export function sameHost(a: string, b: string): boolean {
  return hostOf(a).toLowerCase().replace(/:80$/, '') === hostOf(b).toLowerCase().replace(/:80$/, '');
}

/** Where a target is, for "Verbinde mit …" and the start card. */
export function place(target: Target): string {
  return target.kind === 'simulator' ? 'dem Simulator' : hostOf(target.url);
}

/** The controller as the chip names it: name and address, or only the address. */
export function machineLabel(url: string, name: string | null): string {
  const host = hostOf(url);
  return name ? `${name} · ${host}` : host;
}

/** Why a connect failed, in the operator's words. The backend's own text stays for the details. */
export function connectFailure(target: Target, raw: string): string {
  if (target.kind === 'simulator') return 'Der Simulator ließ sich nicht starten.';
  const host = hostOf(target.url);
  if (!/^wss?:\/\/[^/\s]+/i.test(target.url.trim()) || /URL error|Adresse nicht lesbar|relative URL|invalid/i.test(raw)) {
    return `„${target.url.trim()}“ ist keine gültige Adresse. Sie sieht so aus: ${DEFAULT_URL}`;
  }
  if (/HTTP error|HTTP \d{3}|Handshake/i.test(raw)) return `${host} antwortet, ist aber keine FluidNC-Steuerung.`;
  if (/verweiger|refused|10061|111\)/i.test(raw)) {
    return `${host} lehnt die Verbindung ab. Ist das die Steuerung, und ist sie fertig hochgefahren?`;
  }
  return `Keine Antwort von ${host}. Ist die Maschine eingeschaltet und im selben WLAN?`;
}

export interface Reconnecting {
  attempt: number;
  inSeconds: number;
}

export type Link = 'disconnected' | 'connecting' | 'connected';

/** What the header chip needs to know. */
export interface LinkView {
  link: Link;
  reconnect: Reconnecting | null;
  /** The open (or dropped) connection's target. */
  target: Target | null;
  /** Target of a connect in progress. */
  pending: Target | null;
  /** Controller name from FluidNC, if it gave one. */
  name: string | null;
}

export type ChipTone = 'off' | 'busy' | 'sim' | 'ok' | 'lost';

/** Text and tone of the header chip. The simulator gets its own tone, so it is never taken for the machine. */
export function chipLabel(v: LinkView): { text: string; tone: ChipTone } {
  if (v.reconnect) return { text: `Verbindung verloren · Versuch ${v.reconnect.attempt}`, tone: 'lost' };
  if (v.link === 'connecting') return { text: v.pending ? `Verbinde mit ${place(v.pending)} …` : 'Verbinde …', tone: 'busy' };
  if (v.link === 'connected' && v.target) {
    return v.target.kind === 'simulator'
      ? { text: 'Simulator · schneidet nicht', tone: 'sim' }
      : { text: machineLabel(v.target.url, v.name), tone: 'ok' };
  }
  return { text: 'Nicht verbunden', tone: 'off' };
}

/** The start card replaces the machine page while nothing is connected; never after a drop. */
export function showStartCard(link: Link, reconnect: Reconnecting | null): boolean {
  return link !== 'connected' && reconnect === null;
}

/** Top line of the loss banner. */
export function lossText(r: Reconnecting): string {
  return r.inSeconds > 0 ? `Verbindung verloren · nächster Versuch in ${r.inSeconds} s` : 'Verbindung verloren · verbinde neu …';
}

/**
 * Whether the SD card may be asked right now. A job that still runs on the controller (e.g. the
 * app was restarted mid-cut) must not be disturbed by `$SD/List`, so only a machine at rest is asked.
 */
export function sdCheckAllowed(status: MachineStatus): boolean {
  return (status.state.kind === 'idle' || status.state.kind === 'alarm') && status.sd === null;
}

const MOVING: MachineState['kind'][] = ['run', 'jog', 'home', 'hold'];

/** Why the target may not be switched now; null when it may. */
export function switchBlock(jobBusy: boolean, state: MachineState['kind'] | undefined): string | null {
  if (jobBusy) return 'Ein Job läuft. Wechseln geht erst nach dem Ende.';
  if (state && MOVING.includes(state)) return 'Die Maschine fährt gerade. Wechseln geht erst, wenn sie steht.';
  return null;
}

/** What a network search found, compared with the address used last. */
export type ScanOffer =
  | { kind: 'none' }
  | { kind: 'one'; device: Device; moved: boolean }
  | { kind: 'several'; devices: Device[] };

export function scanOffer(found: Device[], savedUrl: string): ScanOffer {
  const [first] = found;
  if (!first) return { kind: 'none' };
  if (found.length > 1) return { kind: 'several', devices: found };
  return { kind: 'one', device: first, moved: !!savedUrl && !sameHost(first.url, savedUrl) };
}

/** The question asked before connecting to a found controller. Kerf never connects to it on its own. */
export function scanQuestion(d: Device): string {
  return `Gefunden unter ${hostOf(d.url)}, verbinden?`;
}

export type MenuAction = { kind: 'disconnect'; label: string } | { kind: 'connect'; label: string; target: Target };

/**
 * Choices in the chip's menu. Switching closes the current connection, so it waits for the job
 * and the machine (`block`); disconnecting is always offered.
 */
export function menuActions(v: { link: Link; reconnect: Reconnecting | null; targetKind: Target['kind'] | null; savedUrl: string }): MenuAction[] {
  const machine: Target | null = v.savedUrl ? { kind: 'controller', url: v.savedUrl } : null;
  const sim: Target = { kind: 'simulator' };
  const open = v.link === 'connected' || v.reconnect !== null;
  if (!open && v.link === 'connecting') return [{ kind: 'disconnect', label: 'Abbrechen' }];
  if (!open) {
    return [
      ...(machine ? [{ kind: 'connect' as const, label: 'Mit Maschine verbinden', target: machine }] : []),
      { kind: 'connect', label: 'Ohne Maschine ausprobieren', target: sim },
    ];
  }
  const out: MenuAction[] = [{ kind: 'disconnect', label: 'Trennen' }];
  if (v.targetKind === 'controller') out.push({ kind: 'connect', label: 'Zum Simulator wechseln', target: sim });
  else if (machine) out.push({ kind: 'connect', label: 'Zur Maschine wechseln', target: machine });
  return out;
}
