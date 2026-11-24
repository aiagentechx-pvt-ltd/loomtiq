import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.integration.spec.ts'],
    fileParallelism: false,
    testTimeout: 120_000,
    hookTimeout: 180_000,
    // CI only. The reaper is unreliable beside the CI Postgres service.
    // Locally Ryuk stays on so a crashed run does not leave containers behind.
    env: process.env.CI ? { TESTCONTAINERS_RYUK_DISABLED: 'true' } : {},
  },
});
