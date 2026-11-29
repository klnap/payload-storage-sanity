import { defineConfig } from '@playwright/test'

const fixtureUrl = process.env.FIXTURE_URL ?? 'http://localhost:3100'

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.pw.ts',
  outputDir: './test-results',
  timeout: 120_000,
  workers: 1,
  reporter: [['list']],
  webServer: {
    command: 'bun run dev',
    url: `${fixtureUrl}/admin/login`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
  use: {
    baseURL: fixtureUrl,
    trace: 'on',
  },
})
