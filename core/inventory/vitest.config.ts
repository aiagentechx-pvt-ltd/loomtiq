import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    globals: true,
    environment: 'node',
    include: [
      'tests/**/*.spec.ts',
      'ui/http-inventory-read-api.spec.ts',
      'ui/memory-inventory-read-api.spec.ts',
      'ui/http-inventory-command-api.spec.ts',
      'ui/http-handling-unit-api.spec.ts',
      'ui/http-place-rule-api.spec.ts',
      'ui/http-material-request-api.spec.ts',
      'ui/memory-material-request-api.spec.ts',
      'ui/http-measures-api.spec.ts',
      'ui/http-stock-count-api.spec.ts',
      'ui/memory-stock-count-api.spec.ts',
      'ui/allocation-coverage.spec.ts',
      'ui/expired-lot-words.spec.ts',
      'ui/count-review-logic.spec.ts',
      'ui/state-meters.spec.ts',
      'ui/state-shares.spec.ts',
      'ui/use-raise-material-request.spec.ts',
      'ui/use-movement.spec.ts',
      'ui/use-movement-type-words.spec.ts',
      'ui/stock-change-dialogs.spec.tsx',
      'ui/stock-export.spec.ts',
    ],
    exclude: ['tests/integration/**', 'dist/**', 'node_modules/**'],
  },
});
