import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    globals: true,
    environment: 'node',
    include: ['tests/**/*.spec.{ts,tsx}'],
    exclude: ['dist/**', 'node_modules/**', 'tests/integration/**'],
  },
});
