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
  // The answer of a device first: "invalid HTTP version" is a wrong device, not a wrong address.
  if (/HTTP error|HTTP \d{3}|HTTP version|Handshake/i.test(raw)) return `${host} antwortet, ist aber keine FluidNC-Steuerung.`;
  if (/verweiger|refused|10061|111\)/i.test(raw)) {
    return `${host} lehnt die Verbindung ab. Ist das die Steuerung, und ist sie fertig hochgefahren?`;
  }
  if (!/^wss?:\/\/[^/\s]+/i.test(target.url.trim()) || /URL error|Adresse nicht lesbar|relative URL|invalid/i.test(raw)) {
    return `„${target.url.trim()}“ ist keine gültige Adresse. Sie sieht so aus: ${DEFAULT_URL}`;
  }
  return `Keine Antwort von ${host}. Ist die Maschine eingeschaltet und im selben WLAN?`;
}

/** Same simulator, or the same controller however its address was written. */
export function sameTarget(a: Target | null, b: Target | null): boolean {
  if (!a || !b || a.kind !== b.kind) return false;
  return a.kind === 'simulator' || (b.kind === 'controller' && sameHost(a.url, b.url));
}

/** A dropped link being retried. */
export interface Reconnect {
  /** Attempt number, from 1. */
  attempt: number;
  /** Seconds until the next attempt; 0 while it runs. */
  inSeconds: number;
}

export type Link = 'disconnected' | 'connecting' | 'connected';

/** What the header chip needs to know. */
export interface LinkView {
  link: Link;
  reconnect: Reconnect | null;
  /** The open (or dropped) connection's target. */
  target: Target | null;
  /** Target of a connect in progress. */
  pending: Target | null;
  /** Controller name from FluidNC, if it gave one. */
  name: string | null;
  /** The latest report; null while none came since connecting (undefined: not known here). */
  status?: object | null;
}

export type ChipTone = 'off' | 'busy' | 'wait' | 'sim' | 'ok' | 'lost';

/** Connected, but the first report has not come yet. */
export const WAIT_FOR_DATA = 'Warte auf Daten …';

/** Text and tone of the header chip. The simulator gets its own tone, so it is never taken for the machine. */
export function chipLabel(v: LinkView): { text: string; tone: ChipTone } {
  if (v.reconnect) return { text: `Verbindung verloren · Versuch ${v.reconnect.attempt}`, tone: 'lost' };
  if (v.link === 'connecting') return { text: v.pending ? `Verbinde mit ${place(v.pending)} …` : 'Verbinde …', tone: 'busy' };
  if (v.link === 'connected' && v.target) {
    if (v.status === null) return { text: WAIT_FOR_DATA, tone: 'wait' };
    return v.target.kind === 'simulator'
      ? { text: 'Simulator · schneidet nicht', tone: 'sim' }
      : { text: machineLabel(v.target.url, v.name), tone: 'ok' };
  }
  return { text: 'Nicht verbunden', tone: 'off' };
}

/** The start card replaces the machine page while nothing is connected; never after a drop. */
export function showStartCard(link: Link, reconnect: Reconnect | null): boolean {
  return link !== 'connected' && reconnect === null;
}

/** Top line of the loss banner. */
export function lossText(r: Reconnect): string {
  return r.inSeconds > 0 ? `Verbindung verloren · nächster Versuch in ${r.inSeconds} s` : 'Verbindung verloren · verbinde neu …';
}

/** Said whenever the link to the real machine is lost: Kerf can no longer stop it. */
export const LOSS_NOTE = 'Läuft ein Job, fährt die Maschine weiter. Anhalten nur mit Not-Aus oder Feed-Hold-Taster an der Maschine.';

/**
 * Whether the SD card may be asked right now. A job that still runs on the controller (e.g. the
 * app was restarted mid-cut) must not be disturbed by `$SD/List`, so only a machine at rest is asked.
 */
export function sdCheckAllowed(status: MachineStatus): boolean {
  return (status.state.kind === 'idle' || status.state.kind === 'alarm') && status.sd === null;
}

/**
 * Back after a drop during an SD job: whether the controller's report says that job has ended.
 * Only a report of the controller the job runs on counts; null while it is not known.
 */
export function detachedEnd(ranOn: Target | null, now: Target | null, status: MachineStatus | null): { alarm: boolean } | null {
  if (!sameTarget(ranOn, now) || !status || status.sd) return null;
  if (status.state.kind === 'idle' || status.state.kind === 'alarm') return { alarm: status.state.kind === 'alarm' };
  return null;
}

/** States in which the machine moves or holds in the middle of a move. */
const MOVING: MachineState['kind'][] = ['run', 'jog', 'home', 'hold'];

/** Why the target may not be switched now; null when it may. */
export function switchBlock(jobBusy: boolean, state: MachineState['kind'] | undefined): string | null {
  if (jobBusy) return 'Ein Job läuft. Wechseln geht erst nach dem Ende.';
  if (state && MOVING.includes(state)) return 'Die Maschine fährt gerade. Wechseln geht erst, wenn sie steht.';
  // A held job may go on once the door closes; a program in check mode is still running.
  if (state === 'door' || state === 'check') return 'Die Maschine ist nicht in Ruhe (Tür offen oder Prüfmodus). Wechseln geht erst danach.';
  return null;
}

/** An SD job that went on without Kerf: anything but its own controller is held back. */
export const DETACHED_BLOCK = 'Wechseln geht erst, wenn der Job auf der Steuerung fertig ist.';

/** What decides whether a connect may start. */
export interface ConnectContext {
  link: Link;
  reconnect: Reconnect | null;
  /** The open (or dropped) connection's target. */
  target: Target | null;
  jobBusy: boolean;
  /** Where a detached SD job runs (job run `detached`); null otherwise. */
  detachedOn: Target | null;
  state: MachineState['kind'] | undefined;
}

/**
 * Why connecting to `to` is held back now; null when it may start. Checked in every state, not
 * only while connected: a detached SD job also holds back the simulator after "Nicht mehr versuchen".
 */
export function connectBlock(to: Target, c: ConnectContext): string | null {
  if (c.detachedOn && !sameTarget(to, c.detachedOn)) return DETACHED_BLOCK;
  // A connect the operator started is running: it can be cancelled, not overtaken.
  if (c.link === 'connecting' && !c.reconnect) return 'Verbindung wird gerade aufgebaut';
  const open = c.link === 'connected' || c.reconnect !== null;
  if (open && !sameTarget(to, c.target)) return switchBlock(c.jobBusy, c.state);
  return null;
}

/** One way to disconnect while a job runs. */
export interface DisconnectChoice {
  label: string;
  /** The backend resets the controller, which stops the job. */
  stop: boolean;
}

/** What disconnecting does to a job; null when no job runs. */
export interface DisconnectWarning {
  text: string;
  /** The choices besides "Abbrechen"; the one that stops the job is red. */
  choices: DisconnectChoice[];
  /**
   * Set for a short while (see DisconnectFacts.waited) when no report of this session is in yet:
   * the stop choice shows locked, with this line (see choiceLocked). Without a report the backend
   * cannot tell a file job from a machine at rest; it asks itself, waits 1 s and, without an
   * answer, says no reset went out (MAY_RUN_ON).
   */
  waiting: string | null;
}

/** What decides the question before disconnecting. */
export interface DisconnectFacts {
  /** The job store's run state. */
  run: string;
  link: Link;
  /** A job taken over from before a reload (see Connected.busy); null otherwise. */
  adopted: 'stream' | 'sd' | null;
  /** The latest report of this session; null while none is in. */
  status: Pick<MachineStatus, 'state' | 'sd'> | null;
  /**
   * The question has been open for 1 s, or the machine counts as stale: no longer wait for a
   * report, the stop choice may be taken.
   */
  waited: boolean;
}

/** How long the stop choice waits for a first report (ms). */
export const WAIT_FOR_STATUS_MS = 1000;

/** Only the stop choice waits; "Trennen, Job läuft weiter" is never locked. */
export function choiceLocked(w: DisconnectWarning, c: DisconnectChoice): boolean {
  return w.waiting !== null && c.stop;
}

const ABORT_TEXT = 'Job läuft. Trennen bricht ihn sofort ab, die Maschine braucht danach eine Referenzfahrt.';
export const WAIT_FOR_STATUS = 'Warte auf Stand der Steuerung …';

/**
 * Asked before disconnecting while a job runs. A job Kerf sends (streamed, or SD while Kerf
 * watches) gets a reset on disconnect (src-tauri machine.rs `close`). A file job on the controller
 * (a detached SD job, or one the report shows) may go on or be stopped: the backend resets only
 * when asked to. With the link down nothing reaches the controller either way, so the job goes on.
 * Without a job known to the store, the report decides: a file job, or a program moving.
 */
export function disconnectWarning(f: DisconnectFacts): DisconnectWarning | null {
  if (f.run === 'running') return { text: ABORT_TEXT, choices: [{ label: 'Trennen und Job abbrechen', stop: true }], waiting: null };
  if (f.link !== 'connected') {
    return f.run === 'detached'
      ? { text: 'Der Job läuft auf der Steuerung weiter. Anhalten nur an der Maschine.', choices: [{ label: 'Trotzdem trennen', stop: false }], waiting: null }
      : null;
  }
  if (f.run === 'detached' && f.adopted === 'stream') {
    return {
      text: 'Ein Job läuft (von vorher). Trennen bricht ihn sofort ab, die Maschine braucht danach eine Referenzfahrt.',
      choices: [{ label: 'Trennen und Job abbrechen', stop: true }],
      waiting: null,
    };
  }
  if (f.run === 'detached' || f.status?.sd) {
    return {
      text: 'Auf der Steuerung läuft ein Job von der SD-Karte. Er kann nach dem Trennen weiterlaufen, oder Kerf hält ihn an (danach braucht die Maschine eine Referenzfahrt).',
      choices: [
        { label: 'Trennen, Job läuft weiter', stop: false },
        { label: 'Job anhalten und trennen', stop: true },
      ],
      waiting: f.status || f.waited ? null : WAIT_FOR_STATUS,
    };
  }
  const kind = f.status?.state.kind;
  if (kind === 'run' || kind === 'hold' || kind === 'home') {
    return {
      text: 'Die Maschine fährt ein Programm. Trennen hält sie sofort an, danach braucht sie eine Referenzfahrt.',
      choices: [{ label: 'Trennen und anhalten', stop: true }],
      waiting: null,
    };
  }
  return null;
}

/** After "Job anhalten und trennen" without a reset (no report in time, or the link failed). */
export const MAY_RUN_ON = 'Job läuft möglicherweise weiter – an der Maschine prüfen';

/**
 * What "Trennen" does with the operator's choice (null: no question was needed). The job counts
 * as stopped (and the torch as off) only when the backend says a reset went out; a stop asked for
 * without one tells the operator to check the machine.
 */
export async function disconnectFlow(
  c: DisconnectChoice | null,
  to: { disconnect(stop: boolean): Promise<boolean>; stopped(): void; warn(text: string): void },
): Promise<void> {
  const reset = await to.disconnect(c?.stop ?? true);
  if (reset) to.stopped();
  else if (c?.stop) to.warn(MAY_RUN_ON);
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
  const who = d.hostName ? `Steuerung „${d.hostName}“` : 'Steuerung';
  return `${who} gefunden unter ${hostOf(d.url)}. Verbinden?`;
}

/** Look of a choice: the main one, a plain one, or the simulator's own tint. */
export type ActionTone = 'primary' | 'secondary' | 'sim';

export type MenuAction =
  | { kind: 'disconnect'; label: string; tone: ActionTone; block: null }
  | { kind: 'connect'; label: string; tone: ActionTone; target: Target; block: string | null }
  /** Opens the connection tab to type a machine address. */
  | { kind: 'address'; label: string; tone: ActionTone; block: null };

const SIM: Target = { kind: 'simulator' };

/**
 * Choices in the chip's menu. Connecting elsewhere closes the current connection, so it carries
 * the reason it is held back (`block`); disconnecting is always offered (with a warning while a
 * job runs, see `disconnectWarning`).
 */
export function menuActions(c: ConnectContext & { savedUrl: string; failure: Target | null }): MenuAction[] {
  const machine: Target | null = c.savedUrl ? { kind: 'controller', url: c.savedUrl } : null;
  const connect = (label: string, target: Target): MenuAction => ({
    kind: 'connect',
    label,
    target,
    tone: target.kind === 'simulator' ? 'sim' : 'secondary',
    block: connectBlock(target, c),
  });
  const address: MenuAction = { kind: 'address', label: 'Mit Maschine verbinden …', tone: 'secondary', block: null };
  const open = c.link === 'connected' || c.reconnect !== null;
  if (!open && c.link === 'connecting') return [{ kind: 'disconnect', label: 'Abbrechen', tone: 'secondary', block: null }];
  if (open) {
    const out: MenuAction[] = [{ kind: 'disconnect', label: c.reconnect ? 'Nicht mehr versuchen' : 'Trennen', tone: 'secondary', block: null }];
    if (c.target?.kind === 'controller') out.push(connect('Zum Simulator wechseln', SIM));
    else out.push(machine ? connect('Zur Maschine wechseln', machine) : address);
    return out;
  }
  const out: MenuAction[] = [];
  if (c.detachedOn) out.push(connect('Wieder verbinden', c.detachedOn));
  else if (c.failure) out.push(connect('Erneut versuchen', c.failure));
  if (!out.some((a) => a.kind === 'connect' && a.target.kind === 'controller')) {
    out.push(machine ? connect('Mit Maschine verbinden', machine) : address);
  }
  if (!out.some((a) => a.kind === 'connect' && a.target.kind === 'simulator')) out.push(connect('Ohne Maschine ausprobieren', SIM));
  // The first real choice is the main one; the simulator keeps its own tint.
  const first = out[0];
  if (first && first.tone === 'secondary') out[0] = { ...first, tone: 'primary' };
  return out;
}

/**
 * The connection menu's lines about a job on the controller, so that each thing is said once:
 * the line under the state says that it runs, the reason under the held-back choices why they
 * wait. While the disconnect question is open it says that the job runs; the line keeps quiet.
 */
export function menuJobNote(f: { detached: boolean; adopted: 'stream' | 'sd' | null; asking: boolean; block: string | null }): {
  head: string | null;
  foot: string | null;
} {
  const foot = f.block;
  if (!f.detached || f.asking) return { head: null, foot };
  return { head: f.adopted === 'stream' ? 'Ein Job läuft (von vorher).' : 'Auf der Steuerung läuft noch ein Job von der SD-Karte.', foot };
}

/** What a menu choice does; a held-back choice does nothing. Returns whether it ran. */
export function runAction(a: MenuAction, to: { disconnect(): void; connect(target: Target): void; address(): void }): boolean {
  if (a.block) return false;
  if (a.kind === 'disconnect') to.disconnect();
  else if (a.kind === 'connect') to.connect(a.target);
  else to.address();
  return true;
}
