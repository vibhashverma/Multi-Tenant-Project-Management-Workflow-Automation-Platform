import { defineConfig, devices } from '@playwright/test';

/** Records the product-tour video against the real local stack (not a test suite). */
export default defineConfig({
  testDir: '.',
  outputDir: '../../../evidence/demo/raw',
  workers: 1,
  reporter: 'list',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:3000',
    viewport: { width: 1366, height: 768 },
    video: { mode: 'on', size: { width: 1366, height: 768 } },
  },
  webServer: { command: 'npm run start', url: 'http://localhost:3000', reuseExistingServer: true, timeout: 120_000 },
});
