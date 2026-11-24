import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// One run over every schema package. The coverage gate and the mutation run use this config,
// because the renderers are exercised by the tests of the packages that sit on top of them.
const root = fileURLToPath(new URL('../..', import.meta.url));

export default defineConfig({
  root,
  resolve: { tsconfigPaths: true },
  // Keep the member expression so tests can set both modes.
  define: { 'process.env.NODE_ENV': 'process.env.NODE_ENV' },
  test: {
    environment: 'node',
    setupFiles: ['platform/schema/form/test/setup.ts'],
    include: ['platform/schema/*/test/**/*.test.ts', 'platform/schema/*/test/**/*.test.tsx'],
    maxWorkers: 4,
    testTimeout: 30_000,
    hookTimeout: 30_000,
    coverage: {
      provider: 'v8',
      include: ['platform/schema/*/src/**/*.ts', 'platform/schema/*/src/**/*.tsx'],
      exclude: [
        'platform/schema/playground/**',
        // Read-only presentation. Validity is decided before these branches run.
        'platform/schema/form/src/display.tsx',
        // Grid cell paint. Edits and validation are not decided here.
        'platform/schema/grid/src/cells.tsx',
        // CSSOM geometry after mount. No data or validation decisions.
        'platform/schema/grid/src/paint.tsx',
      ],
      reporter: ['text', 'json-summary'],
      reportsDirectory: 'platform/schema/coverage',
      thresholds: { lines: 94, statements: 94, functions: 92, branches: 90 },
    },
  },
});
