import { defineConfig, devices } from '@playwright/test'

// Host tests, including the 10k-row scroll, always hit the production preview of the playground.
// Port 4176 is not the Vite dev server (4173), and an existing server is not reused.
const hostPreview = 'http://127.0.0.1:4176'

export default defineConfig({
  fullyParallel: false,
  // One browser on CI so the 10k-row frame budget is not sharing a runner with a second test.
  workers: process.env.CI ? 1 : undefined,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  projects: [
    {
      name: 'host',
      testDir: './playground/tests',
      use: { baseURL: hostPreview, ...devices['Desktop Chrome'] },
    },
    {
      name: 'conformance',
      testDir: './conformance/e2e',
      use: { baseURL: 'http://127.0.0.1:4174', ...devices['Desktop Chrome'] },
    },
  ],
  webServer: [
    {
      // `nx run schema-playground:e2e` builds first. This serves that build.
      command: 'node ../../../node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 4176 --strictPort',
      cwd: './playground',
      url: hostPreview,
      reuseExistingServer: false,
      timeout: 180_000,
    },
    {
      command: 'node ../../node_modules/vite/bin/vite.js --config conformance/e2e/vite.config.mjs',
      cwd: '.',
      url: 'http://127.0.0.1:4174',
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
})
