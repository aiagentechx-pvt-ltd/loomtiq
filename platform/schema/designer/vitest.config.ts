import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: __dirname,
  resolve: { tsconfigPaths: true },
  // Keep the member expression so tests can set both modes.
  define: { 'process.env.NODE_ENV': 'process.env.NODE_ENV' },
  test: {
    environment: 'node',
    setupFiles: ['test/setup.ts'],
    include: ['test/**/*.test.ts', 'test/**/*.test.tsx'],
    maxWorkers: 4,
    // The palette and properties tests drive many dialogs in jsdom. On a shared CI runner one
    // took 32 s, so the limit is 60 s.
    testTimeout: 60_000,
    hookTimeout: 30_000,
    coverage: {
      provider: 'v8',
      enabled: true,
      include: ['src/**/*.ts', 'src/**/*.tsx'],
      reportsDirectory: 'coverage',
      thresholds: { lines: 94, statements: 94, functions: 92, branches: 90 },
    },
  },
});
