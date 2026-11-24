import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  root: __dirname,
  cacheDir: '../../node_modules/.vite/ui',
  plugins: [react()],
  build: {
    lib: {
      entry: {
        index: 'src/index.ts',
        grid: 'src/grid/index.ts',
        shell: 'src/shell/entry.ts',
        form: 'src/form/entry.ts',
      },
      formats: ['es'],
    },
    rollupOptions: {
      external: [
        'react',
        'react-dom',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        'antd',
        /^antd\//,
        'dayjs',
        /^dayjs\//,
        'ag-grid-community',
        'ag-grid-react',
        /^ag-grid-community\//,
        /^ag-grid-react\//,
        'react-hook-form',
        'zod',
      ],
    },
    outDir: 'dist',
    emptyOutDir: true,
  },
});
