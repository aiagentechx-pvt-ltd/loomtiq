// Regenerates platform/schema/core/FORMAT.md from the zod schemas in core.
// The source is bundled with Vite first, so the script does not depend on a built dist.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'vite'

const root = fileURLToPath(new URL('../../..', import.meta.url))
const entry = join(root, 'platform/schema/core/src/format-reference.ts')
const target = join(root, 'platform/schema/core/FORMAT.md')
const outDir = mkdtempSync(join(tmpdir(), 'schema-format-'))
try {
  await build({
    root,
    configFile: false,
    logLevel: 'silent',
    resolve: { tsconfigPaths: true },
    ssr: { noExternal: true },
    build: {
      ssr: entry,
      outDir,
      emptyOutDir: true,
      minify: false,
      rollupOptions: { output: { format: 'esm', entryFileNames: 'format-reference.mjs' } },
    },
  })
  const { renderFormatReference } = await import(pathToFileURL(join(outDir, 'format-reference.mjs')).href)
  writeFileSync(target, renderFormatReference())
  console.log(`wrote ${target}`)
} finally {
  rmSync(outDir, { recursive: true, force: true })
}
