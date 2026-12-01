import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    globals: true,
    environment: 'node',
    include: ['tests/integration/**/*.spec.ts'],
    fileParallelism: false,
    // One process: parallel isolates all recreate loomtiq_testing_core_inventory_w1.
    isolate: false,
    testTimeout: 60_000,
    hookTimeout: 120_000,
    env: {
      TESTCONTAINERS_RYUK_DISABLED: 'true',
    },
  },
});
