import { defineConfig } from 'vitest/config';
import { svelte } from '@sveltejs/vite-plugin-svelte';

// Tauri expects a fixed port and serves the built files from ui/dist.
export default defineConfig({
  root: 'ui',
  plugins: [svelte()],
  clearScreen: false,
  server: { port: 5173, strictPort: true },
  // Its own module, so it finds the core (models/step.worker.ts).
  worker: { format: 'es' },
  build: { outDir: 'dist', emptyOutDir: true, target: 'es2023' },
  test: { root: '.', include: ['ui/src/**/*.test.ts'], setupFiles: ['ui/src/test-setup.ts'] },
});
