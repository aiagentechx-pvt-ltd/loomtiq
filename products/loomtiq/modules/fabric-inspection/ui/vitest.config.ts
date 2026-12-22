import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: __dirname,
  resolve: {
    tsconfigPaths: true,
  },
  plugins: [react()],
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['../../../apps/web/src/test/setup.ts'],
    include: ['**/*.spec.tsx'],
    testTimeout: 20_000,
  },
});
