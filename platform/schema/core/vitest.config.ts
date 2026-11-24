import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: __dirname,
  resolve: { tsconfigPaths: true },
  // Keep the member expression so tests can set both modes.
  define: { 'process.env.NODE_ENV': 'process.env.NODE_ENV' },
  test: {
    environment: 'node',
    testTimeout: 30_000,
    hookTimeout: 30_000,
    include: ['test/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      enabled: true,
      include: ['src/**/*.ts'],
      reportsDirectory: 'coverage',
      thresholds: { lines: 94, statements: 94, functions: 92, branches: 90 },
    },
  },
});
