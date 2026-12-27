import { untrack } from 'svelte';
import { thcBackend } from './backend';
import type { MachineStatus, ThcSettings, ThcStatus, ThcTarget } from './backend/types';
import { m } from './i18n/i18n.svelte';
import { job } from './job/job.svelte';
import { machine } from './machine.svelte';
import { hasThc } from './machine-limits';
import { profiles } from './profile/profile.svelte';
import { RestWatch } from './rest-watch';
import { reloadPageOnHotUpdate } from './hot-reload';
import { kept } from './store/kept';

/** The address the machine profile suggests; '' if it knows none. */
export const defaultThcUrl = () => profiles.active.equipment.thcUrl;
const urlKey = () => profiles.key('kerf.thcUrl');
/** Ten reports a second come from the THC; this much silence means its values are old. */
const STALE_AFTER_MS = 1500;
/** After this much silence the connection counts as lost, even without word from the backend. */
const LOST_AFTER_MS = 5000;
const RETRY_MS = 5000;

type Link = 'off' | 'connecting' | 'connected';
/** The connection ended because the THC went silent (Kerf's own reason, worded when shown). */
const SILENT = Symbol('silent');

/** Tauri rejects with a string, the preview with an `Error`. */
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

function readUrl(): string {
  try {
    return kept.getItem(urlKey()) || defaultThcUrl();
  } catch {
    return defaultThcUrl();
  }
}

/**
 * The THC over Wi-Fi. It follows the machine connection: with the simulator it connects to the
 * THC simulator, with the controller to `url`. Losing it does not stop anything (the THC
 * regulates on its own); Kerf only loses the display and the settings.
 */
class ThcStore {
  link = $state<Link>('off');
  status = $state<ThcStatus | null>(null);
  stale = $state(false);
  /**
   * The last report, kept when the THC goes silent or is closed: with the machine out of reach
   * too, "the torch was on last" is all that is known (see arcAlarm). Replaced by each report;
   * forgotten once the machine is seen at rest or was reset (see forgetArc).
   */
  last = $state<ThcStatus | null>(null);
  settings = $state<ThcSettings | null>(null);
  /** Why the settings could not be read (shown while connected). */
  settingsError = $state<string | null>(null);
  url = $state(readUrl());
  /** Why the last connect failed or the connection ended: the backend's words, or SILENT. */
  #error = $state<string | typeof SILENT | null>(null);
  /** That reason in words, in the current language. */
  get error(): string | null {
    return this.#error === SILENT ? m().thc.summary.silent : this.#error;
  }

  #session = 0;
  /** Bumped per connect and close: an answer for an older attempt is ignored. */
  #attempt = 0;
  #lastStatus = 0;
  #listening: Promise<unknown> | null = null;
  #retry: ReturnType<typeof setTimeout> | undefined;
  #watchdog: ReturnType<typeof setInterval> | undefined;
  #reloading = false;
  /** Wanted by the machine connection; cleared when the machine disconnects. */
  #wanted: ThcTarget | null = null;

  /** The THC itself is off (passthrough) and reports no fault. */
  get off() {
    return this.link === 'connected' && !this.stale && this.status?.code === 0 && !this.status.enable;
  }

  /**
   * Settings may be changed: THC off and no job on the machine. Between two contours the THC is
   * off too, but a change there would land in the middle of the job.
   */
  get editable() {
    return this.off && !job.busy && machine.status?.state.kind === 'idle';
  }

  /** Called when the machine connection changes. A machine without a THC has nothing to follow. */
  follow(kind: 'simulator' | 'controller' | null) {
    const want: ThcTarget | null = !hasThc()
      ? null
      : kind === 'simulator'
        ? { kind: 'simulator' }
        : kind === 'controller' && this.url
          ? { kind: 'url', url: this.url }
          : null;
    if (JSON.stringify(want) === JSON.stringify(this.#wanted)) return;
    this.#wanted = want;
    if (want) void this.#connect(want);
    else void this.#close();
  }

  /** Changes the THC address (real THC only) and connects there. */
  setUrl(url: string) {
    this.url = url.trim() || defaultThcUrl();
    try {
      kept.setItem(urlKey(), this.url);
    } catch {
      // Private mode: the address is just not remembered.
    }
    if (this.#wanted?.kind === 'url') {
      this.#wanted = { kind: 'url', url: this.url };
      void this.#connect(this.#wanted);
    }
  }

  /** Another machine profile is in use: its THC's address holds, and the last report was another's. */
  useMachine() {
    this.url = readUrl();
    this.last = null;
  }

  /** The machine was seen at rest or was reset: a torch that was on last is off now. */
  forgetArc() {
    this.last = null;
  }

  #rest = new RestWatch();

  /**
   * A machine report (`fresh`: connected and not stale). With no job and several reports at rest
   * in a row, a torch that was on last is off. One Idle says nothing: FluidNC reports Idle during
   * every pierce dwell and while M3 waits for the arc.
   */
  machineSeen(status: MachineStatus | null, fresh: boolean, jobBusy: boolean, at = Date.now()) {
    if (!status) return;
    const k = status.state.kind;
    if (this.#rest.see(status, fresh && !jobBusy && (k === 'idle' || k === 'alarm'), at)) this.forgetArc();
  }

  retryNow() {
    if (!this.#wanted || this.link !== 'off') return;
    void this.#connect(this.#wanted);
  }

  async loadSettings() {
    const attempt = this.#attempt;
    try {
      const s = await thcBackend.settings();
      if (attempt !== this.#attempt) return;
      this.settings = s;
      this.settingsError = null;
    } catch (e) {
      if (attempt === this.#attempt) this.settingsError = errorText(e);
    }
  }

  /** Sends only the given values; returns the THC's reason when refused. */
  async set(values: ThcSettings): Promise<string | null> {
    if (!this.editable) return m().thcPanel.onlyWhenOff;
    try {
      this.settings = await thcBackend.set(values);
      return null;
    } catch (e) {
      return errorText(e);
    }
  }

  async #connect(target: ThcTarget) {
    this.#listen();
    clearTimeout(this.#retry);
    const attempt = ++this.#attempt;
    this.#session = 0;
    this.link = 'connecting';
    this.#error = null;
    try {
      const { session } = await thcBackend.connect(target);
      if (attempt !== this.#attempt) return; // the machine or the address moved on meanwhile
      this.#session = session;
      this.#lastStatus = Date.now();
      this.link = 'connected';
      this.#startWatchdog();
      await this.loadSettings();
    } catch (e) {
      if (attempt !== this.#attempt) return;
      this.#lost(errorText(e));
    }
  }

  /** The connection failed or ended: show it and try again later. */
  #lost(reason: string | typeof SILENT) {
    clearInterval(this.#watchdog);
    this.#session = 0;
    this.link = 'off';
    this.status = null;
    this.stale = false;
    this.#error = reason;
    clearTimeout(this.#retry);
    this.#retry = setTimeout(() => this.retryNow(), RETRY_MS);
  }

  async #close() {
    this.#attempt++;
    clearTimeout(this.#retry);
    clearInterval(this.#watchdog);
    this.#session = 0;
    this.link = 'off';
    this.status = null;
    this.stale = false;
    this.settings = null;
    this.settingsError = null;
    this.#error = null;
    await thcBackend.disconnect();
  }

  #listen() {
    this.#listening ??= thcBackend
      .onEvent((ev) => {
        if (!this.#session || ev.session !== this.#session) return;
        if (ev.closed !== null) {
          this.#lost(ev.closed);
          return;
        }
        this.status = ev.status;
        if (ev.status) this.last = ev.status;
        this.#lastStatus = Date.now();
        this.stale = false;
        // Changed at the knob or the THC menu: read the settings again.
        const s = ev.status;
        if (s && this.settings && Math.abs(s.target - (this.settings.targetVolts ?? s.target)) > 0.05 && !this.#reloading) {
          this.#reloading = true;
          void this.loadSettings().finally(() => (this.#reloading = false));
        }
      })
      .catch((e) => {
        this.#listening = null;
        this.#error = errorText(e);
      });
  }

  #startWatchdog() {
    clearInterval(this.#watchdog);
    this.#watchdog = setInterval(() => {
      if (this.link !== 'connected') return;
      const silent = Date.now() - this.#lastStatus;
      this.stale = silent > STALE_AFTER_MS;
      if (silent > LOST_AFTER_MS) {
        // The backend should have said so; do not rely on it.
        void thcBackend.disconnect();
        this.#lost(SILENT);
      }
    }, 500);
  }
}

export const thc = new ThcStore();

// Keep the THC with the machine: connect when the machine connects, close when it is closed on
// purpose. A dropped machine link (reconnecting) keeps the THC: it is a separate device.
$effect.root(() => {
  $effect(() => {
    const kind = machine.link === 'connected' || machine.reconnect ? machine.targetKind : null;
    thc.follow(kind);
  });
  $effect(() => {
    // A machine at rest for a while, with no job, has the torch off, whatever the THC said last.
    const status = machine.status;
    const fresh = machine.link === 'connected' && !machine.stale;
    const busy = job.busy;
    untrack(() => thc.machineSeen(status, fresh, busy));
  });
});

reloadPageOnHotUpdate(import.meta.hot);
