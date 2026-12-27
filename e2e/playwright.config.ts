import { defineConfig, devices } from '@playwright/test';
import { API_DIST, API_URL, TARGET_URL, WEB_DIR, WEB_URL, apiEnv, webEnv } from './stack';

/**
 * Starts the target server, the API + worker (one process, as on Render) and the built web app,
 * then runs the specs. Build first: `pnpm test:e2e` from the repo root does both.
 */
export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI
    ? [['github'], ['list'], ['html', { open: 'never' }]]
    : [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: WEB_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'desktop',
      testMatch: /(monitoring|a11y)\.spec\.ts/,
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'mobile',
      testMatch: /(mobile|layout)\.spec\.ts/,
      // iPhone 13 viewport, touch and user agent, in Chromium (the only browser CI installs).
      use: { ...devices['iPhone 13'], browserName: 'chromium' },
    },
  ],
  webServer: [
    {
      command: 'tsx target-server.ts',
      url: `${TARGET_URL}/health`,
      reuseExistingServer: false,
    },
    {
      command: `tsx scripts/prepare-db.ts && node ${API_DIST}/combined.js`,
      url: `${API_URL}/api/health`,
      env: apiEnv,
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command: 'pnpm exec next start',
      cwd: WEB_DIR,
      url: `${WEB_URL}/login`,
      env: { ...webEnv, PORT: new URL(WEB_URL).port },
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
