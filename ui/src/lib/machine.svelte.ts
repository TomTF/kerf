import { backend, isTauri } from './backend';
import type { MachineStatus, Position, Realtime, SessionEvent, Target } from './backend/types';
import {
  connectFailure,
  readLastTarget,
  readSavedUrl,
  sameTarget,
  saveLastTarget,
  sdCheckAllowed,
  storage,
  switchBlock,
  type Link,
  type Reconnect,
} from './connection';
import {
  changesOffset,
  changesXYOffset,
  homingReply,
  homingSent,
  homingStep,
  isStartupBanner,
  NO_ZERO,
  NOT_HOMED,
  zeroAxes,
  zeroNow,
  type Homing,
  type ZeroStamp,
} from './job/preflight';
import type { Axis } from './jog';
import { m } from './i18n/i18n.svelte';
import { alarmText, messageText } from './machine-format';
import { notice } from './notice.svelte';
import { reloadPageOnHotUpdate } from './hot-reload';

export type { Link, Reconnect };

export interface LogLine {
  dir: 'in' | 'out';
  text: string;
}

const LOG_LIMIT = 200;
/** Status is polled every 200 ms; older than this and the shown values are not trustworthy. */
const STALE_AFTER_MS = 1500;

/** Whether `wco` already has the offset `expected` asks for, on the axes it names. */
function sameOffset(wco: Position, expected: Partial<Position>): boolean {
  return (['x', 'y', 'z'] as const).every((a) => expected[a] === undefined || Math.abs(wco[a] - expected[a]) < 0.0005);
}

/** Longest wait for a new work offset to show in the status (ms). */
const OFFSET_WAIT_MS = 6000;
/** Waits between reconnect attempts after the link dropped (s); the last one repeats. */
const RECONNECT_DELAYS = [1, 2, 4, 8, 15];

export type SdCard = 'unknown' | 'ready' | 'none';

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
  savedUrl = $state(readSavedUrl(storage()));
  /** Simulator or controller, whichever was connected last (kept across starts). */
  lastTarget = $state<Target | null>(readLastTarget(storage()));
  /** Target of the connect in progress, for "Verbinde mit …". */
  pending = $state<Target | null>(null);
  /** Why the last connect on request failed, in plain words; cleared by the next connect. */
  failure = $state<{ target: Target; text: string } | null>(null);
  /** Controller name from FluidNC (none for the simulator). */
  name = $state<string | null>(null);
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
  /** Waiting for the offset change under way to show (see whenOffsetSettled). */
  #offsetWaiters: ((wco: Position | null) => void)[] = [];
  #homing = $state<Homing>(NOT_HOMED);
  /**
   * A homing finished since the operator connected (kept over a dropped link, lost by an alarm or
   * a controller restart).
   */
  homed = $derived(this.#homing.homed);
  /** When the last homing finished (ms); null while not homed. */
  homedAt = $state<number | null>(null);
  /**
   * When Kerf last set the work zero per axis, with the offset the controller then reported;
   * cleared when the target changes.
   */
  zero = $state<ZeroStamp>(NO_ZERO);
  /**
   * When the last run on this target ended (any job; set by the job store). A zero set before it
   * was used by that run. Cleared with `zero` when the target changes.
   */
  cutAt = $state<number | null>(null);
  /** `zero` while the controller still has that offset (see zeroNow). */
  zeroTimes = $derived(zeroNow(this.zero, this.status?.wco));
  /** Axes of the zero being set, stamped once the controller shows the new offset. */
  #zeroAxes: Axis[] = [];
  /** True while connected but no status arrived for STALE_AFTER_MS. */
  stale = $state(false);
  /** While stale: how long (ms) no report came, in steps of the watchdog (500 ms); 0 otherwise. */
  silentMs = $state(0);
  /** Code of the alarm the controller reported, until the machine is idle again. */
  alarmCode = $state<number | null>(null);
  /** That alarm in words, in the current language (made when read, so it follows a switch). */
  alarm = $derived(this.alarmCode === null ? null : alarmText(this.alarmCode));
  /**
   * Limit switches that reported "triggered" during the last alarm, e.g. `X`: kept after the unlock
   * or homing lets them go, so the interrupted job can still say which one it hit.
   */
  alarmLimits = $state('');
  error = $state<string | null>(null);
  /** Whether the controller has the input for the ohmic contact; null until it was asked (ohmic.svelte.ts). */
  ohmicInput = $state<boolean | null>(null);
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
  /** What the open (or dropped) connection goes to; the THC follows it. */
  target = $state<Target | null>(null);
  targetKind = $derived<Target['kind'] | null>(this.target?.kind ?? null);
  /** Session whose SD card is still to be asked, once the machine is at rest (0: none). */
  #sdPending = 0;
  #retryTimer: ReturnType<typeof setInterval> | undefined;
  /** Bumped per reconnect loop, so a loop that was replaced cannot clear the newer one. */
  #retryLoop = 0;
  #retryNow: (() => void) | null = null;
  /**
   * The operator's last disconnect choice ("Trennen, Job läuft weiter" is false). A connect that
   * finishes after that disconnect is closed the same way, not with a reset the operator declined.
   */
  #lastStop = true;
  #connectedListeners: ((c: { session: number; busy: 'stream' | 'sd' | null; target: Target }) => void)[] = [];
  /** Why the work zero may not change now (see lockOffsets); null when it may. */
  #offsetLock: () => string | null = () => null;
  /** Why the X/Y zero may not change now while Z may (see lockOffsets); null when it may. */
  #xyLock: () => string | null = () => null;

  /**
   * `why` says when no line may move the work zero (the phase "Unterbrochen", see phase-state),
   * `xy` when no line may move its X or Y (the locked areas of a rest sheet, S1): a surface probe
   * still sets Z. Checked for every line sent, so the console and every zero button hit the same
   * lock; a job's own probe (G10 in the job) goes out with the job and is not touched.
   */
  lockOffsets(why: () => string | null, xy: () => string | null = () => null) {
    this.#offsetLock = why;
    this.#xyLock = xy;
  }

  /**
   * Calls `fn` whenever a connection is up. `busy` says what runs on a session the backend handed
   * back as it was (the window was reloaded mid-job); the job store adopts that job.
   */
  onConnected(fn: (c: { session: number; busy: 'stream' | 'sd' | null; target: Target }) => void) {
    this.#connectedListeners.push(fn);
  }

  #overrideListeners: ((pct: number) => void)[] = [];
  /** Calls `fn` with the feed override whenever a report changes it (the run notes since when). */
  onFeedOverride(fn: (pct: number) => void) {
    this.#overrideListeners.push(fn);
  }

  /**
   * Connects on the operator's request. Stops any reconnect in progress, and a connect still in
   * flight is dropped in favour of this one.
   */
  async connect(target: Target) {
    this.#stopReconnect();
    this.#setHoming(NOT_HOMED);
    await this.#connect(target);
  }

  /** Another machine profile is in use (nothing is connected then): its own addresses hold. */
  useMachine() {
    this.savedUrl = readSavedUrl(storage());
    this.lastTarget = readLastTarget(storage());
    this.failure = null;
    this.target = null;
    this.zero = NO_ZERO;
    this.cutAt = null;
    this.#setHoming(NOT_HOMED);
  }

  /**
   * At app start: one attempt at the last target, no retries. Connecting only reads (status
   * polls); nothing is unlocked, reset or held.
   */
  async startup(target: Target | null) {
    if (!target || this.link !== 'disconnected' || this.reconnect) return;
    await this.connect(target);
  }

  /** Changes between simulator and machine; refused while a job runs or the machine moves. */
  async switchTo(target: Target, jobBusy: boolean) {
    if (!sameTarget(target, this.target) && switchBlock(jobBusy, this.status?.state.kind)) return;
    await this.connect(target);
  }

  async #connect(target: Target): Promise<boolean> {
    const attempt = ++this.#attempt;
    this.link = 'connecting';
    this.pending = target;
    this.error = null;
    this.failure = null;
    this.#session = 0;
    this.#early = [];
    // What the last connection reported belongs to it: a zero still waiting for its offset must
    // not settle on the next controller's first report, nor its alarm or SD card show there.
    this.#dropOffsetChange();
    this.status = null;
    this.sd = 'unknown';
    this.alarmCode = null;
    try {
      this.#listening ??= backend.onEvent((ev) => this.#onEvent(ev)).catch((e: unknown) => {
        this.#listening = null; // try to listen again with the next connect
        throw e;
      });
      await this.#listening;
      const c = await backend.connect(target);
      if (attempt !== this.#attempt) {
        // Cancelled meanwhile. After "Trennen" the late connection is closed; a newer connect
        // replaces it in the backend anyway, and closing here could hit that newer one.
        // `link` may have changed while awaiting; TypeScript still sees 'connecting'.
        if ((this.link as Link) !== 'disconnected') return false;
        if (!c.busy) {
          await backend.disconnect(this.#lastStop);
          return false;
        }
        // A job runs on that session (the window was reloaded mid-job). Closing it is no way
        // out: a job the backend sends is reset with its session whatever `stop` says, and a
        // file job would go on with nobody watching. Kerf keeps the connection and shows the
        // job, with Stopp at hand; "Trennen" then asks as usual.
        this.#attempt = attempt;
        notice.show(m().jobRun.keptForJob, null, 'warn');
      }
      this.#session = c.session;
      this.url = c.url;
      this.name = c.name ?? null;
      this.link = 'connected';
      this.pending = null;
      // A zero set on another machine (or the simulator) says nothing about this one.
      // A short reconnect to the same target keeps both: FluidNC keeps G54.
      if (JSON.stringify(this.lastTarget) !== JSON.stringify(target)) {
        this.zero = NO_ZERO;
        this.cutAt = null;
      }
      this.target = target;
      this.lastTarget = target;
      if (target.kind === 'controller') this.savedUrl = target.url;
      saveLastTarget(storage(), target);
      this.#lastStatus = Date.now();
      this.#startWatchdog();
      // The SD card is asked once the first report shows the machine at rest (see #onEvent).
      this.#sdPending = c.session;
      const early = this.#early.filter((ev) => ev.session === c.session);
      this.#early = [];
      early.forEach((ev) => this.#onEvent(ev));
      for (const fn of this.#connectedListeners) fn({ session: c.session, busy: c.busy ?? null, target });
      return true;
    } catch (e) {
      if (attempt === this.#attempt) {
        // Tauri rejects with a string, the preview with an `Error`.
        const raw = e instanceof Error ? e.message : String(e);
        this.pending = null;
        this.failure = { target, text: connectFailure(target, raw) };
        // A failed connect on request leaves nothing open; the reconnect loop keeps its target.
        if (!this.reconnect) this.target = null;
        this.#reset(raw);
      }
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
    const target = this.target;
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

  /**
   * Closes the connection on the operator's request. A running job is stopped; with `stop` false a
   * file job on the controller goes on (see disconnectWarning). Resolves to whether a reset went
   * out (false also when the backend failed).
   */
  async disconnect(stop = true): Promise<boolean> {
    // Cancelling a connect the operator started never stops a file job there: nothing of that
    // controller was seen yet. (The reconnect loop keeps the choice; its question says it.)
    if (this.link === 'connecting' && !this.reconnect) stop = false;
    this.#lastStop = stop;
    this.#stopReconnect();
    this.#setHoming(NOT_HOMED);
    this.target = null;
    this.pending = null;
    this.failure = null;
    this.name = null;
    this.#attempt++;
    try {
      return await backend.disconnect(stop);
    } catch (e) {
      this.error = String(e);
      return false;
    } finally {
      this.#reset(null);
    }
  }

  /** Sends one line; false when it did not get out (the reason is in `error`). */
  async send(line: string): Promise<boolean> {
    const text = line.trim();
    if (!text) return false;
    const locked = changesOffset(text) ? (this.#offsetLock() ?? (changesXYOffset(text) ? this.#xyLock() : null)) : null;
    if (locked) {
      // Not a fault of the link (no red `error`): the console line and a notice say why.
      const why = m().machine.notSent(locked);
      this.#push({ dir: 'in', text: why });
      notice.show(why, null, 'warn');
      return false;
    }
    this.#setHoming(homingSent(this.#homing, text));
    this.#push({ dir: 'out', text });
    try {
      await backend.send(text);
      return true;
    } catch (e) {
      this.error = String(e);
      return false;
    }
  }

  /** Sends a line that changes the work offset (zero here) and holds checks until it shows. */
  async setOffset(line: string, expected?: Partial<Position>) {
    this.#holdChecks(zeroAxes(line));
    if (!(await this.send(line))) {
      this.#zeroAxes = [];
      this.#offsetSettled();
      return;
    }
    // The controller took it (`ok`) and the offset it reports is already the new one ("Ecke hier"
    // where the old zero was): no report will show a change, so do not wait the full time.
    const wco = this.status?.wco;
    if (this.offsetPending && expected && wco && sameOffset(wco, expected)) this.#offsetSettled();
  }

  /**
   * Undo of a zero: sends `line` (G10 L2 with the old offset) and puts back the zero times from
   * before. They count only while the controller reports that old offset (see zeroNow), so an
   * undo the controller did not take leaves the zero "von früher".
   */
  async restoreOffset(line: string, stamp: ZeroStamp) {
    this.#holdChecks([]);
    if (await this.send(line)) this.zero = stamp;
    else this.#offsetSettled();
  }

  /**
   * The offset the controller reports once the change under way shows, or the wait for it is
   * over (then it may be the old one: the controller did not take it). Now if none is under way.
   */
  whenOffsetSettled(): Promise<Position | null> {
    if (!this.offsetPending) return Promise.resolve(this.status?.wco ?? null);
    return new Promise((done) => this.#offsetWaiters.push(done));
  }

  /**
   * A sequence the job store sent ("Z antasten") set the offset of `axes`; `before` is the offset
   * from before it. Stamps them once a report shows the new offset, or after `waitMs` (the same
   * offset again changes nothing). The sequence ended without error, so the controller took it.
   */
  offsetTaken(axes: Axis[], before: Position, waitMs: number) {
    this.#holdChecks(axes, before, waitMs);
    if (this.status?.wco && wcoKey(this.status.wco) !== this.#offsetBefore) this.#offsetSettled();
  }

  /** Checks wait for the new offset; `axes` are stamped once it shows. */
  #holdChecks(axes: Axis[], before = this.status?.wco, waitMs = OFFSET_WAIT_MS) {
    this.#zeroAxes = axes;
    this.#offsetBefore = before ? wcoKey(before) : '';
    this.offsetPending = true;
    clearTimeout(this.#offsetTimer);
    this.#offsetTimer = setTimeout(() => this.#offsetSettled(), waitMs);
  }

  /** Drops the offset change under way unstamped; its waiters learn nothing (null). */
  #dropOffsetChange() {
    clearTimeout(this.#offsetTimer);
    this.offsetPending = false;
    this.#zeroAxes = [];
    this.#offsetBefore = '';
    const waiters = this.#offsetWaiters;
    this.#offsetWaiters = [];
    for (const done of waiters) done(null);
  }

  /**
   * The new offset shows in a report (or the wait is over: the same zero again changes nothing).
   * Only then is the zero stamped, with the offset the controller reports.
   */
  #offsetSettled() {
    clearTimeout(this.#offsetTimer);
    this.offsetPending = false;
    const axes = this.#zeroAxes;
    this.#zeroAxes = [];
    const wco = this.status?.wco;
    const waiters = this.#offsetWaiters;
    this.#offsetWaiters = [];
    for (const done of waiters) done(wco ? { ...wco } : null);
    if (!wco || !axes.length) return;
    const now = Date.now();
    const at = (a: Axis) => (axes.includes(a) ? now : this.zero[a]);
    // Zeroed before the homing: the machine position was not known (see ZeroStamp.unhomed).
    const kept = (this.zero.unhomed ?? []).filter((a) => !axes.includes(a));
    const unhomed = this.homed ? kept : [...kept, ...axes];
    this.zero = { x: at('x'), y: at('y'), z: at('z'), wco: { ...wco }, ...(unhomed.length ? { unhomed } : {}) };
  }

  /**
   * Browser preview only (`?ready`, screenshots): as if homed and the zero just set at the
   * reported offset.
   */
  previewPrepared(axes: ('x' | 'y' | 'z')[] = ['x', 'y', 'z']) {
    if (isTauri || !this.status?.wco) return;
    this.#setHoming({ homed: true, running: false, sent: false });
    const now = Date.now();
    const at = (a: 'x' | 'y' | 'z') => (axes.includes(a) ? now : null);
    this.zero = { x: at('x'), y: at('y'), z: at('z'), wco: { ...this.status.wco } };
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
        const msg = event.value;
        if (msg.type === 'status') {
          this.status = msg.value;
          this.#setHoming(homingStep(this.#homing, msg.value.state.kind));
          const feed = msg.value.overrides?.feed;
          if (feed !== undefined && feed !== this.feedOverride) {
            this.feedOverride = feed;
            for (const fn of this.#overrideListeners) fn(feed);
          }
          if (this.offsetPending && msg.value.wco && wcoKey(msg.value.wco) !== this.#offsetBefore) this.#offsetSettled();
          this.#lastStatus = Date.now();
          this.stale = false;
          this.silentMs = 0;
          if (this.#sdPending === session && sdCheckAllowed(msg.value)) {
            this.#sdPending = 0;
            void this.#checkSd(session);
          }
          // An alarm stays visible until the machine is idle again (after unlock or homing).
          if (msg.value.state.kind === 'idle') this.alarmCode = null;
          const pins = msg.value.pins;
          const limits = (['X', 'Y', 'Z'] as const).filter((a) => pins[`limit${a}`]).join(', ');
          if (this.alarmCode !== null && limits) this.alarmLimits = limits;
          return;
        }
        if (msg.type === 'alarm') {
          this.alarmCode = msg.value;
          this.alarmLimits = '';
        }
        if (msg.type === 'ok' || msg.type === 'error' || msg.type === 'alarm') this.#setHoming(homingReply(this.#homing, msg.type));
        const pin = msg.type === 'other' && /^\$\/probe\/toolsetter_pin=(\S*)/i.exec(msg.value);
        if (pin) this.ohmicInput = !!pin[1] && pin[1].toUpperCase() !== 'NO_PIN';
        // A restarted controller (power dip, plasma noise) has lost its position.
        if (msg.type === 'other' && isStartupBanner(msg.value)) this.#setHoming(NOT_HOMED);
        this.#push({ dir: 'in', text: messageText(msg) });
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
        this.#reset(m().machine.lost(event.value));
        this.#startReconnect();
    }
  }

  #setHoming(h: Homing) {
    // A homing clears `homed` while it runs, so each one that finishes sets the time anew.
    if (h.homed && !this.#homing.homed) this.homedAt = Date.now();
    else if (!h.homed) this.homedAt = null;
    this.#homing = h;
  }

  #startWatchdog() {
    clearInterval(this.#watchdog);
    this.#watchdog = setInterval(() => {
      const silent = Date.now() - this.#lastStatus;
      this.stale = this.link === 'connected' && silent > STALE_AFTER_MS;
      this.silentMs = this.stale ? silent : 0;
    }, 500);
  }

  #reset(error: string | null) {
    clearInterval(this.#watchdog);
    this.#session = 0;
    this.#sdPending = 0;
    this.#early = [];
    this.link = 'disconnected';
    this.status = null;
    this.feedOverride = 100;
    this.sd = 'unknown';
    this.ohmicInput = null;
    this.#offsetSettled();
    this.stale = false;
    this.silentMs = 0;
    if (error) this.error = error;
  }

  #push(line: LogLine) {
    this.log = [...this.log.slice(-(LOG_LIMIT - 1)), line];
  }
}

export const machine = new MachineStore();

reloadPageOnHotUpdate(import.meta.hot);
