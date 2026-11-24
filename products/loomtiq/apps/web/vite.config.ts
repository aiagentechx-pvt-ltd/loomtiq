import react from '@vitejs/plugin-react';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Connect, Plugin } from 'vite';
import { defineConfig } from 'vite';
import { webAliases } from './alias';

function htmlNoStore(): Plugin {
  const attach = (middlewares: Connect.Server) => {
    middlewares.use((req: IncomingMessage, res: ServerResponse, next: Connect.NextFunction) => {
      const url = req.url?.split('?')[0] ?? '';
      if (url === '/' || url.endsWith('.html')) {
        const setHeader = res.setHeader.bind(res);
        res.setHeader = ((name: string, value: number | string | readonly string[]) => {
          if (name.toLowerCase() === 'cache-control') {
            return setHeader('Cache-Control', 'no-store');
          }
          return setHeader(name, value);
        }) as ServerResponse['setHeader'];
        res.setHeader('Cache-Control', 'no-store');
      }
      next();
    });
  };
  return {
    name: 'html-no-store',
    configureServer(server) {
      attach(server.middlewares);
    },
    configurePreviewServer(server) {
      attach(server.middlewares);
    },
  };
}

export default defineConfig({
  root: __dirname,
  cacheDir: '../../../../node_modules/.vite/loomtiq-web',
  resolve: { alias: webAliases },
  server: {
    port: 4200,
    host: 'localhost',
    strictPort: true,
    proxy: {
      '/auth': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
      '/v1': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
  preview: {
    port: 4300,
    host: 'localhost',
    strictPort: true,
  },
  plugins: [react(), htmlNoStore()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    reportCompressedSize: true,
    rolldownOptions: {
      treeshake: {
        // The org UI barrel re-exports every screen. Unused screens are pure,
        // so the organisation route does not download the company and branch lists.
        moduleSideEffects: (id: string) => !id.includes('/core/org/ui/'),
      },
    },
  },
});
