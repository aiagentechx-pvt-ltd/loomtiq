import { fileURLToPath } from 'node:url'

export default {
  root: fileURLToPath(new URL('./preview', import.meta.url)),
  resolve: { tsconfigPaths: true },
  server: { host: '127.0.0.1', port: 4174, strictPort: true },
}
