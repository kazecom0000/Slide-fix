import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  testMatch: /\.spec\.ts$/,
  timeout: 90_000,
  expect: { timeout: 45_000 },
  workers: 1,
  use: { baseURL: 'http://localhost:4173/', acceptDownloads: true },
  webServer: { command: 'npm run preview -- --port 4173 --strictPort', url: 'http://localhost:4173/', timeout: 45_000 },
  projects: [
    { name: 'chromium', use: devices['Desktop Chrome'] },
    { name: 'webkit-mobile', use: devices['iPhone 13'] },
  ],
});

