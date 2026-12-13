import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  outputDir: '.local/playwright-results',
  workers: 1,
  fullyParallel: false,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { outputFolder: '.local/playwright-report', open: 'never' }]],
  use: { baseURL: 'http://127.0.0.1:5173', headless: true, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', screenshot: 'only-on-failure', trace: 'off' },
  webServer: { command: 'npm run app:dev', url: 'http://127.0.0.1:5173', reuseExistingServer: true, timeout: 30_000 },
});
