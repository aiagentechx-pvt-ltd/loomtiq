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
    isolate: true,
    testTimeout: 30_000,
    hookTimeout: 120_000,
    env: process.env.CI ? { TESTCONTAINERS_RYUK_DISABLED: 'true' } : {},
  },
});
