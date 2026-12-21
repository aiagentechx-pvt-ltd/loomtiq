import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    globals: true,
    environment: 'node',
    include: ['tests/**/*.spec.ts', 'tests/integration/**/*.spec.ts'],
    exclude: ['dist/**', 'node_modules/**'],
  },
});
