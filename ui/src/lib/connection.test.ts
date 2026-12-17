import { describe, expect, it } from 'vitest';
import type { MachineStatus } from './backend/types';
import {
  chipLabel,
  connectFailure,
  hostOf,
  KIND_KEY,
  lossText,
  menuActions,
  readLastTarget,
  saveLastTarget,
  scanOffer,
  scanQuestion,
  sdCheckAllowed,
  showStartCard,
  switchBlock,
  URL_KEY,
  type KeyStore,
  type LinkView,
} from './connection';

function memory(init: Record<string, string> = {}): KeyStore & { data: Record<string, string> } {
  const data = { ...init };
  return { data, getItem: (k) => data[k] ?? null, setItem: (k, v) => void (data[k] = v) };
}

const device = (url: string) => ({ url, hostName: 'fluidnc', version: 'v4.0.3' });
const status = (kind: 'idle' | 'run' | 'alarm' | 'jog', sd: MachineStatus['sd'] = null): MachineStatus => ({
  state: { kind },
  mpos: null,
  wpos: null,
  wco: null,
  feed: 0,
  spindle: 0,
  pins: { limitX: false, limitY: false, limitZ: false, probe: false, door: false, hold: false, reset: false, cycleStart: false },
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

  it('offers the other target, or both when nothing is open', () => {
    const url = 'ws://192.168.0.190/';
    const onSim = menuActions({ link: 'connected', reconnect: null, targetKind: 'simulator', savedUrl: url });
    expect(onSim.map((a) => a.label)).toEqual(['Trennen', 'Zur Maschine wechseln']);
    expect(onSim[1]).toMatchObject({ kind: 'connect', target: { kind: 'controller', url } });
    const onMachine = menuActions({ link: 'connected', reconnect: null, targetKind: 'controller', savedUrl: url });
    expect(onMachine.map((a) => a.label)).toEqual(['Trennen', 'Zum Simulator wechseln']);
    // No machine address known yet: only the simulator can be offered.
    expect(menuActions({ link: 'connected', reconnect: null, targetKind: 'simulator', savedUrl: '' }).map((a) => a.label)).toEqual(['Trennen']);
    expect(menuActions({ link: 'disconnected', reconnect: null, targetKind: null, savedUrl: url }).map((a) => a.label)).toEqual([
      'Mit Maschine verbinden',
      'Ohne Maschine ausprobieren',
    ]);
    expect(menuActions({ link: 'connecting', reconnect: null, targetKind: null, savedUrl: url })).toEqual([{ kind: 'disconnect', label: 'Abbrechen' }]);
    // A dropped link can still be given up.
    expect(menuActions({ link: 'disconnected', reconnect: { attempt: 1, inSeconds: 2 }, targetKind: 'controller', savedUrl: url })[0]?.kind).toBe('disconnect');
  });
});

describe('network search', () => {
  it('asks before connecting to a controller at a new address', () => {
    const offer = scanOffer([device('ws://192.168.0.191/')], 'ws://192.168.0.190/');
    expect(offer).toEqual({ kind: 'one', device: device('ws://192.168.0.191/'), moved: true });
    expect(scanQuestion(device('ws://192.168.0.191/'))).toBe('Gefunden unter 192.168.0.191, verbinden?');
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
