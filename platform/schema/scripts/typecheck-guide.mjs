/**
 * Typecheck every ts and tsx fence in docs/getting-started.md against the package sources.
 * The schema-form typecheck target runs it, so a fence that drifts from the exports fails the check.
 * Run from the repository root: node platform/schema/scripts/typecheck-guide.mjs
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const schemaRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = join(schemaRoot, '../..')
const doc = readFileSync(join(schemaRoot, 'docs/getting-started.md'), 'utf8')
const blocks = []
for (const match of doc.matchAll(/```(ts|tsx)\n([\s\S]*?)```/g)) {
  blocks.push({ lang: match[1], code: match[2] })
}
if (blocks.length < 7) {
  console.error(`getting-started.md has ${blocks.length} ts/tsx fences; expected at least 7`)
  process.exit(1)
}

// The snippets sit inside the repository so imports resolve from the workspace node_modules.
const dir = join(schemaRoot, '.guide-snippets')
rmSync(dir, { recursive: true, force: true })
mkdirSync(dir, { recursive: true })
try {
  blocks.forEach((block, index) => {
    writeFileSync(join(dir, `snippet-${index}.${block.lang}`), block.code)
  })
  writeFileSync(join(dir, 'css.d.ts'), 'declare module "*.css"\n')
  writeFileSync(
    join(dir, 'tsconfig.json'),
    JSON.stringify(
      {
        extends: '../../../tsconfig.base.json',
        compilerOptions: {
          module: 'esnext',
          moduleResolution: 'bundler',
          jsx: 'react-jsx',
          strict: true,
          noEmit: true,
          noUnusedLocals: true,
          noUnusedParameters: true,
          verbatimModuleSyntax: true,
          lib: ['es2022', 'dom', 'dom.iterable'],
          types: ['node'],
        },
        include: ['snippet-*.ts', 'snippet-*.tsx', 'css.d.ts'],
      },
      null,
      2,
    ),
  )
  execFileSync(process.execPath, [join(repoRoot, 'node_modules/typescript/bin/tsc'), '-p', join(dir, 'tsconfig.json'), '--pretty', 'false'], {
    cwd: repoRoot,
    stdio: 'inherit',
  })
  console.log(`typechecked ${blocks.length} getting-started snippets`)
} catch (error) {
  console.error(`guide snippets failed in ${dir}`)
  throw error
} finally {
  rmSync(dir, { recursive: true, force: true })
}
