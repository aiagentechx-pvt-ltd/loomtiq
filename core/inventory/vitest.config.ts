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
      'ui/http-inventory-command-api.spec.ts',
    ],
    exclude: ['tests/integration/**', 'dist/**', 'node_modules/**'],
  },
});
