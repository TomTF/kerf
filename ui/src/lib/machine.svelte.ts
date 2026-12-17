import { backend } from './backend';
import type { MachineStatus, Realtime, SessionEvent, Target } from './backend/types';
import { alarmText, messageText } from './machine-format';

export type Link = 'disconnected' | 'connecting' | 'connected';

export interface LogLine {
  dir: 'in' | 'out';
  text: string;
}

const LOG_LIMIT = 200;
/** Status is polled every 200 ms; older than this and the shown values are not trustworthy. */
const STALE_AFTER_MS = 1500;

/** Longest wait for a new work offset to show in the status (ms). */
const OFFSET_WAIT_MS = 6000;
/** Waits between reconnect attempts after the link dropped (s); the last one repeats. */
const RECONNECT_DELAYS = [1, 2, 4, 8, 15];
const URL_KEY = 'kerf.controllerUrl';

export type SdCard = 'unknown' | 'ready' | 'none';

export interface Reconnect {
  /** Attempt number, from 1. */
  attempt: number;
  /** Seconds until the next attempt; 0 while it runs. */
  inSeconds: number;
}

function wcoKey(w: { x: number; y: number; z: number }): string {
  return `${w.x},${w.y},${w.z}`;
}

/** Machine connection and latest status, shared by all views. */
class MachineStore {
  link = $state<Link>('disconnected');
  /** Set while Kerf tries to get a dropped link back. */
  reconnect = $state<Reconnect | null>(null);
  /** Jobs run from the SD card when it is ready, else they are streamed. */
  sd = $state<SdCard>('unknown');
  /** Controller address last connected to (kept across starts). */
  savedUrl = $state(readSavedUrl());
  url = $state('');
  status = $state<MachineStatus | null>(null);
  /** Feed override in percent. The controller reports it only now and then, so the last value is kept. */
  feedOverride = $state(100);
  /**
   * True right after a zero was set, until a report shows the new work offset (or a few seconds
   * passed: FluidNC sends the offset only every few reports). Checks against the old zero would
   * be wrong meanwhile.
   */
  offsetPending = $state(false);
  #offsetBefore = '';
  #offsetTimer: ReturnType<typeof setTimeout> | undefined;
  /** True while connected but no status arrived for STALE_AFTER_MS. */
  stale = $state(false);
  alarm = $state<string | null>(null);
  error = $state<string | null>(null);
  log = $state<LogLine[]>([]);

  #session = 0;
  /** Id of the open connection (0 when none); job events carry it too. */
  get session() {
    return this.#session;
  }
  /** Bumped by connect and disconnect, so a connect that finishes late can tell it was cancelled. */
  #attempt = 0;
  /** Events that arrive while connecting, before the new session id is known. */
  #early: SessionEvent[] = [];
  #listening: Promise<unknown> | null = null;
  #lastStatus = 0;
  #watchdog: ReturnType<typeof setInterval> | undefined;
  #target: Target | null = null;
  /** What the open (or last wanted) connection goes to; the THC follows it. */
  targetKind = $state<Target['kind'] | null>(null);
  #retryTimer: ReturnType<typeof setInterval> | undefined;
  /** Bumped per reconnect loop, so a loop that was replaced cannot clear the newer one. */
  #retryLoop = 0;
  #retryNow: (() => void) | null = null;

  /** Connects on the operator's request; stops any reconnect in progress. */
  async connect(target: Target) {
    this.#stopReconnect();
    await this.#connect(target);
  }

  async #connect(target: Target): Promise<boolean> {
    if (this.link === 'connecting') return false;
    const attempt = ++this.#attempt;
    this.link = 'connecting';
    this.error = null;
    this.#session = 0;
    this.#early = [];
    try {
      this.#listening ??= backend.onEvent((ev) => this.#onEvent(ev));
      await this.#listening;
      const c = await backend.connect(target);
      if (attempt !== this.#attempt) {
        // Disconnect was pressed while connecting: honour it.
        await backend.disconnect();
        return false;
      }
      this.#session = c.session;
      this.url = c.url;
      this.link = 'connected';
      this.#target = target;
      this.targetKind = target.kind;
      if (target.kind === 'controller') {
        this.savedUrl = target.url;
        saveUrl(target.url);
      }
      this.#lastStatus = Date.now();
      this.#startWatchdog();
      const early = this.#early.filter((ev) => ev.session === c.session);
      this.#early = [];
      early.forEach((ev) => this.#onEvent(ev));
      void this.#checkSd(c.session);
      return true;
    } catch (e) {
      if (attempt === this.#attempt) this.#reset(String(e));
      return false;
    }
  }

  async #checkSd(session: number) {
    try {
      const ready = await backend.sdReady();
      if (session === this.#session) this.sd = ready ? 'ready' : 'none';
    } catch {
      if (session === this.#session) this.sd = 'none';
    }
  }

  /** The link dropped without the operator asking: try again with growing pauses. */
  #startReconnect() {
    const target = this.#target;
    if (!target) return;
    this.#stopReconnect();
    const loop = ++this.#retryLoop;
    let attempt = 0;
    const tryNow = async () => {
      clearInterval(this.#retryTimer);
      this.#retryNow = null;
      this.reconnect = { attempt, inSeconds: 0 };
      const ok = await this.#connect(target);
      if (loop !== this.#retryLoop) return; // cancelled, or a newer drop started its own loop
      if (ok) this.reconnect = null;
      else next();
    };
    const next = () => {
      attempt += 1;
      let wait = RECONNECT_DELAYS[Math.min(attempt - 1, RECONNECT_DELAYS.length - 1)]!;
      this.reconnect = { attempt, inSeconds: wait };
      this.#retryNow = () => void tryNow();
      this.#retryTimer = setInterval(() => {
        if (loop !== this.#retryLoop) return clearInterval(this.#retryTimer);
        wait -= 1;
        if (wait > 0) this.reconnect = { attempt, inSeconds: wait };
        else void tryNow();
      }, 1000);
    };
    next();
  }

  /** Skips the wait of a reconnect in progress. */
  retryNow() {
    this.#retryNow?.();
  }

  #stopReconnect() {
    this.#retryLoop++;
    clearInterval(this.#retryTimer);
    this.#retryNow = null;
    this.reconnect = null;
  }

  async disconnect() {
    this.#stopReconnect();
    this.#target = null;
    this.targetKind = null;
    this.#attempt++;
    try {
      await backend.disconnect();
    } catch (e) {
      this.error = String(e);
    } finally {
      this.#reset(null);
    }
  }

  async send(line: string) {
    const text = line.trim();
    if (!text) return;
    this.#push({ dir: 'out', text });
    try {
      await backend.send(text);
    } catch (e) {
      this.error = String(e);
    }
  }

  /** Sends a line that changes the work offset (zero here) and holds checks until it shows. */
  async setOffset(line: string) {
    this.#offsetBefore = this.status?.wco ? wcoKey(this.status.wco) : '';
    this.offsetPending = true;
    clearTimeout(this.#offsetTimer);
    this.#offsetTimer = setTimeout(() => this.#offsetSettled(), OFFSET_WAIT_MS);
    await this.send(line);
  }

  #offsetSettled() {
    clearTimeout(this.#offsetTimer);
    this.offsetPending = false;
  }

  async realtime(command: Realtime) {
    try {
      await backend.realtime(command);
    } catch (e) {
      this.error = String(e);
    }
  }

  #onEvent(ev: SessionEvent) {
    if (this.link === 'connecting') {
      this.#early.push(ev);
      return;
    }
    const { session, event } = ev;
    if (session !== this.#session) return; // late event of an earlier connection
    switch (event.type) {
      case 'message': {
        const m = event.value;
        if (m.type === 'status') {
          this.status = m.value;
          if (m.value.overrides) this.feedOverride = m.value.overrides.feed;
          if (this.offsetPending && m.value.wco && wcoKey(m.value.wco) !== this.#offsetBefore) this.#offsetSettled();
          this.#lastStatus = Date.now();
          this.stale = false;
          // An alarm stays visible until the machine is idle again (after unlock or homing).
          if (m.value.state.kind === 'idle') this.alarm = null;
          return;
        }
        if (m.type === 'alarm') this.alarm = alarmText(m.value);
        this.#push({ dir: 'in', text: messageText(m) });
        return;
      }
      case 'unparsed':
        this.#push({ dir: 'in', text: event.value });
        return;
      case 'session':
        // FluidNC's WebUI keep-alive and session ids are noise in the console.
        if (!/^(PING|currentID|CURRENT_ID)/i.test(event.value)) this.#push({ dir: 'in', text: `[WebUI] ${event.value}` });
        return;
      case 'disconnected':
        this.#reset(`Verbindung getrennt: ${event.value}`);
        this.#startReconnect();
    }
  }

  #startWatchdog() {
    clearInterval(this.#watchdog);
    this.#watchdog = setInterval(() => {
      this.stale = this.link === 'connected' && Date.now() - this.#lastStatus > STALE_AFTER_MS;
    }, 500);
  }

  #reset(error: string | null) {
    clearInterval(this.#watchdog);
    this.#session = 0;
    this.#early = [];
    this.link = 'disconnected';
    this.status = null;
    this.feedOverride = 100;
    this.sd = 'unknown';
    this.#offsetSettled();
    this.stale = false;
    if (error) this.error = error;
  }

  #push(line: LogLine) {
    this.log = [...this.log.slice(-(LOG_LIMIT - 1)), line];
  }
}

export const machine = new MachineStore();

function readSavedUrl(): string {
  try {
    return localStorage.getItem(URL_KEY) ?? '';
  } catch {
    return '';
  }
}

function saveUrl(url: string) {
  try {
    localStorage.setItem(URL_KEY, url);
  } catch {
    // Private mode or no storage: the address is simply not remembered.
  }
}
