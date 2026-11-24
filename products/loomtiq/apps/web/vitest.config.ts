import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import { testAliases } from './alias';

export default defineConfig({
  plugins: [react()],
  resolve: {
    tsconfigPaths: true,
    alias: testAliases,
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['src/test/setup.ts'],
    include: ['src/**/*.spec.tsx', 'src/**/*.spec.ts'],
    // The first grid render in a file is slow under jsdom on a cold cache.
    testTimeout: 20_000,
  },
});
