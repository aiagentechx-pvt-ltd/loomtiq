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
    testTimeout: 30_000,
    hookTimeout: 30_000,
    coverage: {
      provider: 'v8',
      enabled: true,
      include: ['src/**/*.ts', 'src/**/*.tsx'],
      exclude: [
        // Grid cell paint. Edits and validation are not decided here.
        'src/cells.tsx',
        // CSSOM geometry after mount. No data or validation decisions.
        'src/paint.tsx',
      ],
      reportsDirectory: 'coverage',
      thresholds: { lines: 94, statements: 94, functions: 92, branches: 90 },
    },
  },
});
