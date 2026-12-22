import { defineConfig } from '@playwright/test';

/**
 * Whole ways through the app in a real browser, against the built web demo with its simulator
 * (`npm run test:e2e`). It uses the browser that is installed: Edge on Windows, Chrome elsewhere.
 */
const PORT = 4173;

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'target/e2e',
  // The simulator runs in real time: a job takes as long as it takes.
  timeout: 120_000,
  expect: { timeout: 10_000 },
  workers: 2,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    channel: process.platform === 'win32' ? 'msedge' : 'chrome',
    locale: 'de-AT',
    viewport: { width: 1280, height: 800 },
    screenshot: 'only-on-failure',
  },
  webServer: { command: `npx vite preview --port ${PORT} --strictPort`, port: PORT, reuseExistingServer: false },
});
