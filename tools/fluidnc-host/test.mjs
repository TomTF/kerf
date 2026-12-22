// `npm run test:fluidnc`: builds FluidNC for this computer and runs Kerf's programs through it.
// Needs Linux, or Windows with WSL (git, make, g++ 13).
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const run = (cmd, args, cwd, more = {}) => {
  const r = spawnSync(cmd, args, { cwd, stdio: 'inherit', ...more });
  if (r.error) console.error(String(r.error));
  if (r.status !== 0) process.exit(r.status ?? 1);
};

if (process.platform === 'win32') run('wsl.exe', ['--exec', 'bash', './build.sh'], here);
else run('bash', ['./build.sh'], here);
const root = join(here, '../..');
const only = process.argv.slice(2);
run('cargo', ['test', '--release', '-p', 'kerf-cam', '--test', 'fluidnc_firmware', '--', '--ignored', ...only], root);
// The lines the UI writes itself; a test name given on the command line means one of the above.
if (!only.length) {
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  run(npm, ['run', 'build:wasm'], root, { shell: process.platform === 'win32' });
  run(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', 'ui/src/lib/job/firmware.test.ts'], root, {
    env: { ...process.env, KERF_FLUIDNC: '1' },
  });
}
