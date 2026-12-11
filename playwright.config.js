import { defineConfig } from '@playwright/test';

const PORT = 4317;

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 180_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${PORT}/UniversalConverter/`,
    acceptDownloads: true,
    // Uses the locally installed Google Chrome. Set PW_CHANNEL="" and run
    // `npx playwright install chromium` to use Playwright's bundled browser instead.
    channel: process.env.PW_CHANNEL ?? 'chrome',
  },
  webServer: {
    command: `npm run build && node tests/e2e/pages-server.mjs docs ${PORT}`,
    url: `http://localhost:${PORT}/UniversalConverter/`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
