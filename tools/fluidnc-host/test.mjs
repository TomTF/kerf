// `npm run test:fluidnc`: builds FluidNC for this computer and runs Kerf's programs through it.
// Needs Linux, or Windows with WSL (git, make, g++ 13).
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const run = (cmd, args, cwd) => {
  const r = spawnSync(cmd, args, { cwd, stdio: 'inherit' });
  if (r.error) console.error(String(r.error));
  if (r.status !== 0) process.exit(r.status ?? 1);
};

if (process.platform === 'win32') run('wsl.exe', ['--exec', 'bash', './build.sh'], here);
else run('bash', ['./build.sh'], here);
run(
  'cargo',
  ['test', '--release', '-p', 'kerf-cam', '--test', 'fluidnc_firmware', '--', '--ignored', ...process.argv.slice(2)],
  join(here, '../..'),
);
