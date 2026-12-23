/**
 * For tests only: runs lines on the real FluidNC firmware, built for this computer by
 * `npm run test:fluidnc` (tools/fluidnc-host). What counts is where the torch really was.
 */

/** What happened at the table, see `tools/fluidnc-host/host.cpp`. */
export interface FirmwareEvent {
  t: number;
  /** Machine position (mm). */
  x: number;
  y: number;
  /** Height of the torch tip over the sheet (mm). */
  h: number;
  what: string;
}

export interface FirmwareRun {
  /** From the first of the lines under test on. */
  events: FirmwareEvent[];
  /** The refused line and FluidNC's error number. */
  refused: { line: string; code: number } | null;
  end: 'done' | 'error' | 'alarm' | 'timeout';
  /** Number after `ALARM:`. */
  alarm: number | null;
  /** What the controller printed; with `ohmic` also a report after each probe and after its way back. */
  said: string[];
  /** Where the torch stands at the end. */
  at: { x: number; y: number; h: number };
}

export interface Table {
  /** Machine X/Y of the work zero and of the torch before the lines run. */
  zero?: [number, number];
  start?: [number, number];
  /** Height over the sheet before the lines run. */
  height?: number;
  /** Machine Z of the sheet at X0 Y0. */
  sheet?: number;
  /** The sheet rises this much per mm of X and Y. */
  slope?: [number, number];
  /** Way of the floating head until its switch closes. */
  switchTravel?: number;
  /** Ohmic sensing: the shield of the torch conducts once pressed on by this much; none without. */
  ohmic?: number;
  /** Work Z0 is this far over the sheet before the lines run. */
  zeroOff?: number;
}

type Node = {
  env: Record<string, string | undefined>;
  platform: string;
  cwd(): string;
};
const node = (globalThis as unknown as { process: Node }).process;

/** Set by `npm run test:fluidnc`: the firmware is built. */
export const HAS_FIRMWARE = !!node.env.KERF_FLUIDNC;

/** The UI's tsconfig has no Node types, so the module names stay values. */
const load = async <T>(name: string) => (await import(/* @vite-ignore */ name)) as T;

/**
 * The lines on Kerf's own machine (docs/fluidnc/config.yaml) with soft limits on. Before them the
 * operator zeroes at `zero` and moves to `start`; and something else has left other modes behind
 * (inches, relative, G55): the lines must not rely on what they find.
 */
export async function onFirmware(name: string, lines: readonly string[], table: Table = {}): Promise<FirmwareRun> {
  const { readFileSync, writeFileSync } = await load<{ readFileSync(f: string, e: string): string; writeFileSync(f: string, t: string): void }>('node:fs');
  const { execFile } = await load<{
    execFile(cmd: string, args: string[], o: { maxBuffer: number }, done: (e: unknown, out: string, err: string) => void): void;
  }>('node:child_process');
  const { zero = [0, 0], start = zero, height = 20, sheet = -80, slope = [0, 0], switchTravel = 1.5, zeroOff = 0, ohmic } = table;
  const surface = ([x, y]: [number, number]) => sheet + x * slope[0] + y * slope[1];
  const before = [
    `G53 G0 Z${surface(start) + height}`,
    `G53 G0 X${start[0]} Y${start[1]}`,
    `G10 L2 P1 X${zero[0]} Y${zero[1]} Z${surface(zero) + zeroOff}`,
    'G55 G91 G20',
    'G4 P0.01',
  ];
  const dir = `${node.cwd()}/target/fluidnc-host`;
  let yaml = readFileSync('docs/fluidnc/config.yaml', 'utf8').replace('soft_limits: false', 'soft_limits: true');
  if (ohmic !== undefined) {
    // The second probe input for the ohmic contact; the machine's own file does not have it.
    const nl = yaml.includes('\r\n') ? '\r\n' : '\n';
    yaml = yaml.replace('  pin: gpio.35:low', `  pin: gpio.35:low${nl}  toolsetter_pin: gpio.2:low:pu`);
    if (!yaml.includes('toolsetter_pin')) throw new Error('config.yaml without a probe pin');
  }
  if (!yaml.includes('soft_limits: true')) throw new Error('config.yaml without soft_limits');
  writeFileSync(`${dir}/ui-${name}.yaml`, yaml);
  writeFileSync(`${dir}/ui-${name}.nc`, `${[...before, ...lines].join('\n')}\n`);
  const linux = (f: string) => f.replaceAll('\\', '/').replace(/^([A-Za-z]):/, (_, d: string) => `/mnt/${d.toLowerCase()}`);
  const args = [
    linux(`${dir}/ui-${name}.yaml`),
    linux(`${dir}/ui-${name}.nc`),
    `--sheet=${sheet}`,
    `--slope=${slope.join(',')}`,
    `--switch=${switchTravel}`,
    ...(ohmic === undefined ? [] : [`--ohmic=${ohmic}`]),
  ];
  const host = linux(`${dir}/fluidnc-host`);
  const [cmd, all] = node.platform === 'win32' ? ['wsl.exe', ['--exec', host, ...args]] : [host, args];
  const out = await new Promise<string>((done, fail) => {
    execFile(cmd, all, { maxBuffer: 1 << 28 }, (_, stdout, stderr) => (/^end /m.test(stdout) ? done(stdout) : fail(new Error(`${name}: FluidNC broke off: ${stderr}`))));
  });

  const run: FirmwareRun = { events: [], refused: null, end: 'timeout', alarm: null, said: [], at: { x: 0, y: 0, h: 0 } };
  let testing = false;
  for (const l of out.split('\n')) {
    const w = l.split(' ');
    if (w[0] === 'sent') {
      const k = Number(w[1]);
      if (w[2] !== '0') run.refused = { line: [...before, ...lines][k - 1]!, code: Number(w[2]) };
      if (k === before.length) testing = true;
    } else if (w[0] === 'at' && testing) {
      run.events.push({ t: Number(w[1]), x: Number(w[2]), y: Number(w[3]), h: Number(w[4]), what: w[5]! });
    } else if (w[0] === 'say' && testing) {
      run.said.push(l.slice(4));
      if (w[1]?.startsWith('ALARM:')) run.alarm = Number(w[1].slice(6));
    } else if (w[0] === 'end') {
      run.end = w[1] as FirmwareRun['end'];
      run.at = { x: Number(w[3]), y: Number(w[4]), h: Number(w[5]) };
    }
  }
  if (!testing) throw new Error(`${name}: FluidNC stopped before the lines under test: ${JSON.stringify(run.refused)}`);
  return run;
}
