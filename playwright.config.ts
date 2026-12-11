import { defineConfig, devices } from '@playwright/test'

/**
 * End-to-end tests run against a deployed site (default: production).
 *   E2E_BASE_URL=https://cctu.pages.dev E2E_PASSWORD=... npx playwright test --trace off
 * The signed-in tests need two confirmed test accounts (see e2e/README section in the main README).
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: { baseURL: process.env.E2E_BASE_URL ?? 'https://cctu.pages.dev', trace: 'off', screenshot: 'only-on-failure' },
  projects: [
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
  ],
})
