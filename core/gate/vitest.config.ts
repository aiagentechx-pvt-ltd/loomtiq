import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    globals: true,
    environment: 'node',
    include: ['tests/**/*.spec.ts', '**/*.spec.ts'],
    exclude: ['tests/integration/**', 'dist/**', 'node_modules/**'],
  },
});
