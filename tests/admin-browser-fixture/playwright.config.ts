import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.pw.ts',
  outputDir: './test-results',
  timeout: 120_000,
  workers: 1,
  reporter: [['list']],
  webServer: {
    command: 'bun run dev',
    url: process.env.FIXTURE_URL ?? 'http://localhost:3100',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
  use: {
    baseURL: process.env.FIXTURE_URL ?? 'http://localhost:3100',
    trace: 'retain-on-failure',
  },
})
