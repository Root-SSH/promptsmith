import { defineConfig } from '@playwright/test';

/**
 * End-to-end suite. It starts the fake OpenAI-compatible provider
 * (scripts/fake-provider.mjs, port 4010) and the production preview build
 * (port 3000). Run with `npm run test:e2e` (builds first) or `npx playwright test`.
 */
export default defineConfig({
  testDir: './tests',
  testMatch: /.*\.spec\.ts/,
  timeout: 75_000,
  expect: { timeout: 12_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  reporter: [['list']],
  outputDir: 'tests/.artifacts/results',
  use: {
    baseURL: process.env.BASE_URL || 'http://127.0.0.1:3000',
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    actionTimeout: 15_000,
    navigationTimeout: 20_000,
  },
  webServer: [
    {
      command: 'node scripts/fake-provider.mjs',
      url: 'http://127.0.0.1:4010/health',
      reuseExistingServer: true,
      timeout: 20_000,
    },
    {
      command: 'npm run preview',
      url: 'http://127.0.0.1:3000',
      reuseExistingServer: true,
      timeout: 60_000,
    },
  ],
});
