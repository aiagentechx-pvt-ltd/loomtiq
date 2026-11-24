import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'

const core = fileURLToPath(new URL('../core/src', import.meta.url))
const grid = fileURLToPath(new URL('../grid/src', import.meta.url))
const form = fileURLToPath(new URL('../form/src', import.meta.url))
const designer = fileURLToPath(new URL('../designer/src', import.meta.url))

function cspPreview(): Plugin {
  return {
    name: 'lmtq-csp-preview',
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url ?? ''
        if (url.includes('view=csp')) res.setHeader('Content-Security-Policy', "script-src 'self'")
        next()
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), cspPreview()],
  resolve: {
    tsconfigPaths: true,
    alias: {
      '@loomtiq/schema-core/tokens.css': `${core}/theme/tokens.css`,
      '@loomtiq/schema-core': `${core}/index.ts`,
      '@loomtiq/schema-grid/grid.css': `${grid}/grid.css`,
      '@loomtiq/schema-grid': `${grid}/index.ts`,
      '@loomtiq/schema-form/form.css': `${form}/form.css`,
      '@loomtiq/schema-designer/style.css': `${designer}/designer.css`,
      '@loomtiq/schema-designer/embed': `${designer}/embed-entry.ts`,
      '@loomtiq/schema-designer/form': `${designer}/form.ts`,
      '@loomtiq/schema-designer/grid': `${designer}/grid.ts`,
      '@loomtiq/schema-designer': `${designer}/index.ts`,
      '@loomtiq/schema-form': `${form}/index.ts`,
    },
  },
  server: { host: '127.0.0.1', port: 4173 },
  preview: { host: '127.0.0.1', port: 4176 },
})
