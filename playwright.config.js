import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests/browser',
  timeout: 35_000,
  workers: 2,
  use: {
    baseURL: 'http://localhost:4175',
    channel: process.env.DATACLEAN_BROWSER || undefined,
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npm run preview -- --host localhost --port 4175 --strictPort',
    url: 'http://localhost:4175',
    timeout: 60_000,
    reuseExistingServer: false,
  },
})
