import { describe, expect, it } from 'vitest';
import type { MachineStatus, Target } from './backend/types';
import {
  chipLabel,
  connectBlock,
  connectFailure,
  detachedEnd,
  choiceLocked,
  disconnectFlow,
  disconnectWarning,
  hostOf,
  WAIT_FOR_STATUS_MS,
  KIND_KEY,
  lossText,
  menuActions,
  menuJobNote,
  readLastTarget,
  runAction,
  sameTarget,
  saveLastTarget,
  scanOffer,
  scanQuestion,
  sdCheckAllowed,
  showStartCard,
  switchBlock,
  URL_KEY,
  type ConnectContext,
  type DisconnectFacts,
  type KeyStore,
  type LinkView,
  type MenuAction,
} from './connection';
import { m } from './i18n/i18n.svelte';

const DETACHED_BLOCK = m().connection.block.detached;
const MAY_RUN_ON = m().connection.ask.mayRunOn;
const WAIT_FOR_STATUS = m().connection.ask.waitForStatus;

function memory(init: Record<string, string> = {}): KeyStore & { data: Record<string, string> } {
  const data = { ...init };
  return { data, getItem: (k) => data[k] ?? null, setItem: (k, v) => void (data[k] = v) };
}

const device = (url: string) => ({ url, hostName: 'fluidnc', version: 'v4.0.3' });
const status = (kind: 'idle' | 'run' | 'alarm' | 'jog' | 'hold', sd: MachineStatus['sd'] = null): MachineStatus => ({
  state: kind === 'hold' ? { kind, code: 0 } : { kind },
  mpos: null,
  wpos: null,
  wco: null,
  feed: 0,
  spindle: 0,
  pins: { limitX: false, limitY: false, limitZ: false, probe: false, toolsetter: false, door: false, hold: false, reset: false, cycleStart: false },
  overrides: null,
  sd,
});

describe('last target', () => {
  it('remembers the simulator and the machine address', () => {
    const s = memory();
    expect(readLastTarget(s)).toBeNull();
    saveLastTarget(s, { kind: 'controller', url: 'ws://192.168.0.190/' });
    expect(readLastTarget(s)).toEqual({ kind: 'controller', url: 'ws://192.168.0.190/' });
    saveLastTarget(s, { kind: 'simulator' });
    expect(readLastTarget(s)).toEqual({ kind: 'simulator' });
    // The machine address stays for "Mit Maschine verbinden".
    expect(s.data[URL_KEY]).toBe('ws://192.168.0.190/');
  });

  it('reads an address saved before the kind was stored as the machine', () => {
    expect(readLastTarget(memory({ [URL_KEY]: 'ws://10.0.0.5/' }))).toEqual({ kind: 'controller', url: 'ws://10.0.0.5/' });
    expect(readLastTarget(memory({ [KIND_KEY]: 'controller' }))).toBeNull();
  });

  it('survives a storage that throws or is missing', () => {
    const broken: KeyStore = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
    };
    expect(readLastTarget(broken)).toBeNull();
    expect(() => saveLastTarget(broken, { kind: 'simulator' })).not.toThrow();
    expect(readLastTarget(null)).toBeNull();
  });
});

describe('connect failure texts', () => {
  const machine = { kind: 'controller', url: 'ws://192.168.0.190/' } as const;

  it('asks about power and Wi-Fi when nothing answers', () => {
    expect(connectFailure(machine, 'Keine Verbindung zu ws://192.168.0.190/: keine Antwort innerhalb von 5 s')).toBe(
      'Keine Antwort von 192.168.0.190. Ist die Maschine eingeschaltet und im selben WLAN?',
    );
    expect(connectFailure(machine, 'WebSocket: IO error: Netzwerk nicht erreichbar (os error 10051)')).toContain('Keine Antwort von 192.168.0.190');
  });

  it('tells a refusal, a wrong device and a bad address apart', () => {
    expect(connectFailure(machine, 'WebSocket: IO error: ... verweigerte (os error 10061)')).toContain('lehnt die Verbindung ab');
    expect(connectFailure(machine, 'WebSocket: HTTP error: 404 Not Found')).toBe('192.168.0.190 antwortet, ist aber keine FluidNC-Steuerung.');
    expect(connectFailure({ kind: 'controller', url: '192.168.0.190' }, 'WebSocket: URL error: unsupported scheme')).toContain('keine gültige Adresse');
    // A device that answers in a strange way is a wrong device, not a wrong address.
    expect(connectFailure(machine, 'WebSocket: HTTP format error: invalid HTTP version parsed')).toContain('keine FluidNC-Steuerung');
  });

  it('names the simulator', () => {
    expect(connectFailure({ kind: 'simulator' }, 'Simulator konnte nicht starten: Port belegt')).toBe('Der Simulator ließ sich nicht starten.');
  });
});

describe('header chip', () => {
  const base: LinkView = { link: 'disconnected', reconnect: null, target: null, pending: null, name: null };

  it('never shows the simulator like the machine', () => {
    const sim = chipLabel({ ...base, link: 'connected', target: { kind: 'simulator' } });
    const real = chipLabel({ ...base, link: 'connected', target: { kind: 'controller', url: 'ws://192.168.0.190/' }, name: 'plasma' });
    expect(sim).toEqual({ text: 'Simulator · schneidet nicht', tone: 'sim' });
    expect(real).toEqual({ text: 'plasma · 192.168.0.190', tone: 'ok' });
    expect(chipLabel({ ...base, link: 'connected', target: { kind: 'controller', url: 'ws://192.168.0.190/' } }).text).toBe('192.168.0.190');
  });

  it('waits in amber for the first report, not green', () => {
    const target = { kind: 'controller', url: 'ws://192.168.0.190/' } as const;
    expect(chipLabel({ ...base, link: 'connected', target, status: null })).toEqual({ text: 'Warte auf Daten …', tone: 'wait' });
    expect(chipLabel({ ...base, link: 'connected', target, status: {} }).tone).toBe('ok');
  });

  it('says where it connects to and when the link is lost', () => {
    expect(chipLabel({ ...base, link: 'connecting', pending: { kind: 'controller', url: 'ws://192.168.0.190/' } }).text).toBe('Verbinde mit 192.168.0.190 …');
    expect(chipLabel({ ...base, link: 'connecting', pending: { kind: 'simulator' } }).text).toBe('Verbinde mit dem Simulator …');
    const lost = chipLabel({ ...base, link: 'connecting', reconnect: { attempt: 3, inSeconds: 0 }, target: { kind: 'simulator' } });
    expect(lost).toEqual({ text: 'Verbindung verloren · Versuch 3', tone: 'lost' });
    expect(chipLabel(base)).toEqual({ text: 'Nicht verbunden', tone: 'off' });
  });
});

describe('start card and loss banner', () => {
  it('shows the card only without a connection and without a drop', () => {
    expect(showStartCard('disconnected', null)).toBe(true);
    expect(showStartCard('connecting', null)).toBe(true);
    expect(showStartCard('connected', null)).toBe(false);
    expect(showStartCard('disconnected', { attempt: 1, inSeconds: 4 })).toBe(false);
    expect(showStartCard('connecting', { attempt: 1, inSeconds: 0 })).toBe(false);
  });

  it('counts down to the next attempt', () => {
    expect(lossText({ attempt: 2, inSeconds: 4 })).toBe('Verbindung verloren · nächster Versuch in 4 s');
    expect(lossText({ attempt: 2, inSeconds: 0 })).toBe('Verbindung verloren · verbinde neu …');
  });
});

describe('sd check after connecting', () => {
  it('waits while a job runs on the controller', () => {
    expect(sdCheckAllowed(status('idle'))).toBe(true);
    expect(sdCheckAllowed(status('alarm'))).toBe(true);
    expect(sdCheckAllowed(status('run'))).toBe(false);
    expect(sdCheckAllowed(status('jog'))).toBe(false);
    expect(sdCheckAllowed(status('hold'))).toBe(false);
    // Idle but still reporting SD progress: the file is not closed yet.
    expect(sdCheckAllowed(status('idle', { percent: 40, file: 'kerf-job.nc' }))).toBe(false);
  });
});

describe('switching target', () => {
  it('is held back while a job runs or the machine moves', () => {
    expect(switchBlock(true, 'idle')).toContain('Job läuft');
    expect(switchBlock(false, 'jog')).toContain('fährt');
    expect(switchBlock(false, 'hold')).toContain('fährt');
    expect(switchBlock(false, 'idle')).toBeNull();
    expect(switchBlock(false, 'alarm')).toBeNull();
    expect(switchBlock(false, undefined)).toBeNull();
  });

  it('also waits while the door is open or a program is checked', () => {
    expect(switchBlock(false, 'door')).toContain('nicht in Ruhe');
    expect(switchBlock(false, 'check')).toContain('nicht in Ruhe');
  });
});

const URL = 'ws://192.168.0.190/';
const CONTROLLER = { kind: 'controller', url: URL } as const;
const SIM = { kind: 'simulator' } as const;
const ctx = (over: Partial<ConnectContext> = {}): ConnectContext => ({
  link: 'disconnected',
  reconnect: null,
  target: null,
  jobBusy: false,
  detachedOn: null,
  state: undefined,
  ...over,
});
const labels = (a: MenuAction[]) => a.map((x) => x.label);

describe('connect block', () => {
  it('holds back everything but the controller of a detached SD job, in every state', () => {
    const detached = ctx({ jobBusy: true, detachedOn: CONTROLLER });
    expect(connectBlock(SIM, detached)).toBe(DETACHED_BLOCK);
    expect(connectBlock({ kind: 'controller', url: 'ws://192.168.0.191/' }, detached)).toBe(DETACHED_BLOCK);
    expect(connectBlock({ kind: 'controller', url: 'ws://192.168.0.190:80' }, detached)).toBeNull();
    expect(connectBlock(SIM, { ...detached, link: 'connecting', reconnect: { attempt: 2, inSeconds: 0 }, target: CONTROLLER })).toBe(DETACHED_BLOCK);
  });

  it('waits for a job or a moving machine before switching, and for a connect the operator started', () => {
    expect(connectBlock(SIM, ctx({ link: 'connected', target: CONTROLLER, jobBusy: true }))).toContain('Job läuft');
    expect(connectBlock(SIM, ctx({ link: 'connected', target: CONTROLLER, state: 'jog' }))).toContain('fährt');
    expect(connectBlock(SIM, ctx({ link: 'connected', target: CONTROLLER, state: 'idle' }))).toBeNull();
    expect(connectBlock(SIM, ctx({ link: 'connecting' }))).not.toBeNull();
    // An attempt of the reconnect loop may be overtaken.
    expect(connectBlock(SIM, ctx({ link: 'connecting', reconnect: { attempt: 1, inSeconds: 0 }, target: CONTROLLER }))).toBeNull();
  });

  it('compares targets by kind and host', () => {
    expect(sameTarget(SIM, { kind: 'simulator' })).toBe(true);
    expect(sameTarget(CONTROLLER, { kind: 'controller', url: 'ws://192.168.0.190' })).toBe(true);
    expect(sameTarget(CONTROLLER, SIM)).toBe(false);
    expect(sameTarget(null, SIM)).toBe(false);
  });
});

describe('detached SD job', () => {
  it('is judged only by its own controller', () => {
    expect(detachedEnd(CONTROLLER, SIM, status('idle'))).toBeNull();
    expect(detachedEnd(CONTROLLER, { kind: 'controller', url: 'ws://10.0.0.9/' }, status('idle'))).toBeNull();
    expect(detachedEnd(CONTROLLER, CONTROLLER, status('run', { percent: 50, file: 'kerf-job.nc' }))).toBeNull();
    expect(detachedEnd(CONTROLLER, CONTROLLER, status('idle'))).toEqual({ alarm: false });
    expect(detachedEnd(CONTROLLER, CONTROLLER, status('alarm'))).toEqual({ alarm: true });
    expect(detachedEnd(null, CONTROLLER, status('idle'))).toBeNull();
  });
});

describe('disconnect warning', () => {
  const report = (kind: 'idle' | 'run' | 'hold' | 'home', sd: MachineStatus['sd'] = null) =>
    ({ state: kind === 'hold' ? { kind, code: 0 } : { kind }, sd }) as Pick<MachineStatus, 'state' | 'sd'>;
  const facts = (over: Partial<DisconnectFacts> = {}): DisconnectFacts => ({
    run: 'idle',
    link: 'connected',
    adopted: null,
    status: report('idle'),
    waited: false,
    ...over,
  });
  const SD_CHOICES = [
    { label: 'Trennen, Job läuft weiter', stop: false },
    { label: 'Job anhalten und trennen', stop: true },
  ];

  it('says that disconnecting stops a job Kerf sends', () => {
    const w = disconnectWarning(facts({ run: 'running', status: report('run') }));
    expect(w?.text).toBe('Job läuft. Trennen bricht ihn sofort ab, die Maschine braucht danach eine Referenzfahrt.');
    expect(w?.choices).toEqual([{ label: 'Trennen und Job abbrechen', stop: true }]);
    expect(w?.waiting).toBeNull();
  });

  it('offers to leave a detached SD job running or to stop it, while connected', () => {
    const w = disconnectWarning(facts({ run: 'detached', status: report('run', { percent: 40, file: 'kerf-job.nc' }) }));
    expect(w?.text).toContain('Er kann nach dem Trennen weiterlaufen, oder Kerf hält ihn an');
    expect(w?.choices).toEqual(SD_CHOICES);
    expect(w?.waiting).toBeNull();
  });

  it('locks only the stop choice, and only until a report is in or it waited long enough', () => {
    const w = disconnectWarning(facts({ run: 'detached', status: null }))!;
    expect(w.choices).toEqual(SD_CHOICES);
    expect(w.waiting).toBe(WAIT_FOR_STATUS);
    expect(w.choices.map((c) => choiceLocked(w, c))).toEqual([false, true]);
    // 1 s passed, or the machine counts as stale: the stop choice may be taken.
    const late = disconnectWarning(facts({ run: 'detached', status: null, waited: true }))!;
    expect(late.waiting).toBeNull();
    expect(late.choices.map((c) => choiceLocked(late, c))).toEqual([false, false]);
    const reported = disconnectWarning(facts({ run: 'detached', status: report('run', { percent: 3, file: 'x.nc' }) }))!;
    expect(reported.choices.map((c) => choiceLocked(reported, c))).toEqual([false, false]);
    expect(WAIT_FOR_STATUS_MS).toBe(1000);
  });

  it('asks from the report alone when the store knows no job (after a reload)', () => {
    expect(disconnectWarning(facts({ status: report('run', { percent: 10, file: 'x.nc' }) }))?.choices).toEqual(SD_CHOICES);
    for (const kind of ['run', 'hold', 'home'] as const) {
      expect(disconnectWarning(facts({ status: report(kind) }))?.choices).toEqual([{ label: 'Trennen und anhalten', stop: true }]);
    }
    expect(disconnectWarning(facts({ status: report('idle') }))).toBeNull();
    expect(disconnectWarning(facts({ status: null }))).toBeNull();
  });

  it('a job taken over that the backend sends can only be stopped', () => {
    const w = disconnectWarning(facts({ run: 'detached', adopted: 'stream', status: report('run') }));
    expect(w?.text).toContain('Ein Job läuft (von vorher)');
    expect(w?.choices).toEqual([{ label: 'Trennen und Job abbrechen', stop: true }]);
    expect(disconnectWarning(facts({ run: 'detached', adopted: 'sd', status: report('run', { percent: 42, file: 'kerf-job.nc' }) }))?.choices).toEqual(
      SD_CHOICES,
    );
  });

  it('with the link down only says the job goes on, and is quiet without a job', () => {
    for (const link of ['disconnected', 'connecting'] as const) {
      expect(disconnectWarning(facts({ run: 'detached', link, status: null }))).toEqual({
        text: 'Der Job läuft auf der Steuerung weiter. Anhalten nur an der Maschine.',
        choices: [{ label: 'Trotzdem trennen', stop: false }],
        waiting: null,
      });
    }
    expect(disconnectWarning(facts())).toBeNull();
    expect(disconnectWarning(facts({ run: 'done' }))).toBeNull();
    expect(disconnectWarning(facts({ run: 'failed', link: 'disconnected', status: null }))).toBeNull();
  });
});

describe('disconnecting with the operator\'s choice', () => {
  function to(reset: boolean) {
    const log: string[] = [];
    return {
      log,
      disconnect: async (stop: boolean) => {
        log.push(stop ? 'disconnect' : 'disconnect, job goes on');
        return reset;
      },
      stopped: () => log.push('stopped'),
      warn: (t: string) => log.push(`warn: ${t}`),
    };
  }

  it('counts the job as stopped only when a reset went out', async () => {
    const yes = to(true);
    await disconnectFlow({ label: 'Job anhalten und trennen', stop: true }, yes);
    expect(yes.log).toEqual(['disconnect', 'stopped']);
    const no = to(false);
    await disconnectFlow({ label: 'Job anhalten und trennen', stop: true }, no);
    expect(no.log).toEqual(['disconnect', `warn: ${MAY_RUN_ON}`]);
    expect(MAY_RUN_ON).toBe('Job läuft möglicherweise weiter – an der Maschine prüfen');
  });

  it('leaves the job alone when it is to go on, and stops by default without a question', async () => {
    const on = to(false);
    await disconnectFlow({ label: 'Trennen, Job läuft weiter', stop: false }, on);
    expect(on.log).toEqual(['disconnect, job goes on']);
    const plain = to(false);
    await disconnectFlow(null, plain);
    expect(plain.log).toEqual(['disconnect']);
    // No question (a jog, say), but a reset went out: the torch is off too.
    const reset = to(true);
    await disconnectFlow(null, reset);
    expect(reset.log).toEqual(['disconnect', 'stopped']);
  });
});

describe('menu', () => {
  const menu = (over: Partial<ConnectContext> & { savedUrl?: string; failure?: Target | null } = {}) =>
    menuActions({ savedUrl: URL, failure: null, ...ctx(over), ...over });

  it('offers the other target while connected', () => {
    const onSim = menu({ link: 'connected', target: SIM, state: 'idle' });
    expect(labels(onSim)).toEqual(['Trennen', 'Zur Maschine wechseln']);
    expect(onSim[1]).toMatchObject({ kind: 'connect', target: CONTROLLER, block: null, tone: 'secondary' });
    const onMachine = menu({ link: 'connected', target: CONTROLLER, state: 'idle' });
    expect(labels(onMachine)).toEqual(['Trennen', 'Zum Simulator wechseln']);
    expect(onMachine[1]?.tone).toBe('sim');
  });

  it('opens the connection tab when no machine address is known', () => {
    const a = menu({ link: 'connected', target: SIM, savedUrl: '' });
    expect(a[1]).toMatchObject({ kind: 'address', label: 'Mit Maschine verbinden …' });
    expect(labels(menu({ savedUrl: '' }))).toEqual(['Mit Maschine verbinden …', 'Ohne Maschine ausprobieren']);
  });

  it('carries the reason a switch waits', () => {
    expect(menu({ link: 'connected', target: CONTROLLER, jobBusy: true })[1]?.block).toContain('Job läuft');
  });

  it('says "Nicht mehr versuchen" while the link is lost, "Abbrechen" while connecting', () => {
    expect(menu({ link: 'connecting', reconnect: { attempt: 1, inSeconds: 0 }, target: CONTROLLER })[0]?.label).toBe('Nicht mehr versuchen');
    expect(menu({ link: 'connecting' })).toEqual([{ kind: 'disconnect', label: 'Abbrechen', tone: 'secondary', block: null }]);
  });

  it('puts a retry of the failed target first, and never tints the simulator blue', () => {
    const failed = menu({ failure: { kind: 'controller', url: 'ws://10.0.0.5/' } });
    expect(labels(failed)).toEqual(['Erneut versuchen', 'Ohne Maschine ausprobieren']);
    expect(failed[0]).toMatchObject({ tone: 'primary', target: { kind: 'controller', url: 'ws://10.0.0.5/' } });
    expect(failed[1]?.tone).toBe('sim');
    const simFailed = menu({ failure: SIM });
    expect(labels(simFailed)).toEqual(['Erneut versuchen', 'Mit Maschine verbinden']);
    expect(simFailed[0]?.tone).toBe('sim');
    const plain = menu();
    expect(labels(plain)).toEqual(['Mit Maschine verbinden', 'Ohne Maschine ausprobieren']);
    expect(plain.map((a) => a.tone)).toEqual(['primary', 'sim']);
  });

  it('offers to reconnect to a detached SD job and holds back the simulator', () => {
    const a = menu({ jobBusy: true, detachedOn: CONTROLLER });
    expect(labels(a)).toEqual(['Wieder verbinden', 'Ohne Maschine ausprobieren']);
    expect(a[0]?.block).toBeNull();
    expect(a[1]?.block).toBe(DETACHED_BLOCK);
  });

  it('runs a choice, but not a held-back one', () => {
    const calls: string[] = [];
    const to = { disconnect: () => calls.push('disconnect'), connect: (t: { kind: string }) => calls.push(`connect:${t.kind}`), address: () => calls.push('address') };
    const [disconnect, toSim] = menu({ link: 'connected', target: CONTROLLER, state: 'idle' });
    expect(runAction(disconnect!, to)).toBe(true);
    expect(runAction(toSim!, to)).toBe(true);
    expect(runAction(menu({ link: 'connected', target: SIM, savedUrl: '' })[1]!, to)).toBe(true);
    expect(runAction(menu({ link: 'connected', target: CONTROLLER, jobBusy: true })[1]!, to)).toBe(false);
    expect(calls).toEqual(['disconnect', 'connect:simulator', 'address']);
  });
});

describe('network search', () => {
  it('asks before connecting to a controller at a new address', () => {
    const offer = scanOffer([device('ws://192.168.0.191/')], 'ws://192.168.0.190/');
    expect(offer).toEqual({ kind: 'one', device: device('ws://192.168.0.191/'), moved: true });
    expect(scanQuestion(device('ws://192.168.0.191/'))).toBe('Steuerung „fluidnc“ gefunden unter 192.168.0.191. Verbinden?');
    expect(scanQuestion({ ...device('ws://192.168.0.191/'), hostName: '' })).toBe('Steuerung gefunden unter 192.168.0.191. Verbinden?');
  });

  it('knows the same controller however its address is written', () => {
    expect(scanOffer([device('ws://192.168.0.190/')], 'ws://192.168.0.190:80')).toMatchObject({ kind: 'one', moved: false });
    expect(scanOffer([device('ws://192.168.0.190/')], '')).toMatchObject({ kind: 'one', moved: false });
    expect(scanOffer([], 'ws://192.168.0.190/')).toEqual({ kind: 'none' });
    expect(scanOffer([device('ws://a/'), device('ws://b/')], '').kind).toBe('several');
  });

  it('shortens addresses to the host', () => {
    expect(hostOf('ws://192.168.0.190/')).toBe('192.168.0.190');
    expect(hostOf('ws://thc-plasma.local:81/')).toBe('thc-plasma.local:81');
    expect(hostOf(' 10.0.0.2 ')).toBe('10.0.0.2');
  });
});

describe('menu job note', () => {
  it('says the job on the controller once', () => {
    // Detached SD job, menu open: the line under the state says it runs, the reason below why
    // switching waits.
    expect(DETACHED_BLOCK).toBe('Wechseln geht erst, wenn der Job auf der Steuerung fertig ist.');
    expect(menuJobNote({ detached: true, adopted: null, asking: false, block: DETACHED_BLOCK })).toEqual({
      head: 'Auf der Steuerung läuft noch ein Job von der SD-Karte.',
      foot: DETACHED_BLOCK,
    });
    // The disconnect question is open: it says that the job runs.
    expect(menuJobNote({ detached: true, adopted: 'sd', asking: true, block: DETACHED_BLOCK })).toEqual({ head: null, foot: DETACHED_BLOCK });
    expect(menuJobNote({ detached: true, adopted: 'stream', asking: false, block: null }).head).toBe('Ein Job läuft (von vorher).');
    // Other reasons stay.
    expect(menuJobNote({ detached: false, adopted: null, asking: false, block: 'Die Maschine fährt gerade. Wechseln geht erst, wenn sie steht.' })).toEqual({
      head: null,
      foot: 'Die Maschine fährt gerade. Wechseln geht erst, wenn sie steht.',
    });
  });
});
