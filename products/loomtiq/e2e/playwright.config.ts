import { defineConfig, devices } from '@playwright/test';
import { requireLocalDatabase } from './src/settings';

// Checked here, because the servers below write to both databases when they start.
requireLocalDatabase('DATABASE_URL');
requireLocalDatabase('IAM_DATABASE_URL');

const onCi = Boolean(process.env.CI);
const reuseExistingServer = !onCi;
// IAM sends the browser back to this address after sign-in (AUTH_REDIRECT_URI in .env.example).
const webOrigin = 'http://localhost:4200';

export default defineConfig({
  testDir: './src',
  // One customer, one user: a sign-in ends the sign-in of a test beside it.
  workers: 1,
  retries: onCi ? 1 : 0,
  use: {
    baseURL: webOrigin,
    trace: 'retain-on-failure',
    ...devices['Desktop Chrome'],
  },
  projects: [
    { name: 'prepare', testMatch: '**/*.setup.ts' },
    { name: 'smoke', testMatch: '**/*.spec.ts', dependencies: ['prepare'] },
  ],
  webServer: [
    {
      name: 'iam',
      command: 'node dist/main.js',
      cwd: '../../../platform/iam',
      url: 'http://localhost:3100/health',
      reuseExistingServer,
    },
    {
      name: 'api',
      command: 'node dist/main.js',
      cwd: '../apps/api',
      url: 'http://localhost:3000/health',
      reuseExistingServer,
    },
    {
      name: 'web',
      command: 'node ../../../../node_modules/vite/bin/vite.js preview --port 4200 --strictPort',
      cwd: '../apps/web',
      url: webOrigin,
      reuseExistingServer,
    },
  ],
});
