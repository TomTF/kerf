import { defineConfig } from 'vitest/config';
import { svelte } from '@sveltejs/vite-plugin-svelte';

/** The browser tests run under the rules of the installed app (CSP). It adds a nonce for the <style> of the page, which switches 'unsafe-inline' off; a hash does the same here. */
const appRules = {
  name: 'kerf-app-rules',
  async configurePreviewServer(server: { middlewares: { use(f: (req: unknown, res: { setHeader(k: string, v: string): void }, next: () => void) => void): void } }) {
    const fs = 'node:fs'; // without the types of node
    const { readFileSync } = (await import(fs)) as { readFileSync(p: string, e: string): string };
    const conf = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8')) as { app: { security: { csp: string } } };
    const style = /<style>([\s\S]*?)<\/style>/.exec(readFileSync('ui/dist/index.html', 'utf8'))?.[1] ?? '';
    const sum = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(style)));
    const hash = btoa(String.fromCharCode(...sum));
    const csp = conf.app.security.csp.replace("style-src 'self'", `style-src 'self' 'sha256-${hash}'`);
    server.middlewares.use((_req, res, next) => (res.setHeader('Content-Security-Policy', csp), next()));
  },
};

// Tauri expects a fixed port and serves the built files from ui/dist.
export default defineConfig({
  root: 'ui',
  plugins: [svelte(), appRules],
  clearScreen: false,
  server: { port: 5173, strictPort: true },
  // Its own module, so it finds the core (models/step.worker.ts).
  worker: { format: 'es' },
  build: { outDir: 'dist', emptyOutDir: true, target: 'es2023' },
  test: { root: '.', include: ['ui/src/**/*.test.ts'], setupFiles: ['ui/src/test-setup.ts'] },
});
