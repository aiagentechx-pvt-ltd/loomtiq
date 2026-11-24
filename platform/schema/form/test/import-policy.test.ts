import { readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { formImportRegex, specifierBlocked } from '../../scripts/import-policy.mjs'

const packageRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const htmlInjection = 'dangerously' + 'SetInnerHTML'

function sourceFiles(dir: string): string[] {
  const found: string[] = []
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry)
    if (statSync(path).isDirectory()) found.push(...sourceFiles(path))
    else if (entry.endsWith('.ts') || entry.endsWith('.tsx')) found.push(path)
  }
  return found
}

describe('form import allow-list', () => {
  it('allows react, react-dom, react-hook-form, lmtq-core, lmtq-grid, and relative modules', () => {
    const rootRegex = formImportRegex(0)
    const nestedRegex = formImportRegex(1)
    for (const spec of [
      'react',
      'react/jsx-runtime',
      'react-dom',
      'react-dom/client',
      'react-hook-form',
      'antd',
      'antd/es/input',
      'dayjs',
      '@tanstack/react-virtual',
      '@loomtiq/schema-core',
      '@loomtiq/schema-grid',
      '@loomtiq/decimal',
      '@loomtiq/money',
      './model.js',
    ]) {
      expect(specifierBlocked([{ regex: rootRegex }], spec), spec).toBe(false)
    }
    for (const spec of [
      '@loomtiq/schema-core/src/index.ts',
      '@loomtiq/schema-core/src',
      '@loomtiq/schema-core/tokens.css',
      '@loomtiq/schema-grid/dist/index.js',
      '@loomtiq/schema-grid/src/grid.js',
      '@loomtiq/schema-grid/grid.css',
      '@loomtiq/schema-designer',
      '@loomtiq/money/columns',
      '@loomtiq/decimal/src',
      '@loomtiq/quantity',
      '@tanstack/react-table',
      'axios',
      '../package.json',
      '../../core/src/index.js',
    ]) {
      expect(specifierBlocked([{ regex: rootRegex }], spec), spec).toBe(true)
    }
    expect(specifierBlocked([{ regex: nestedRegex }], '../model.js')).toBe(false)
    expect(specifierBlocked([{ regex: nestedRegex }], '../../outside.js')).toBe(true)
  })

  it('keeps every form source import inside the allow-list', () => {
    const offenders: string[] = []
    for (const file of sourceFiles(join(packageRoot, 'src'))) {
      const nested = relative(join(packageRoot, 'src'), file).includes('/')
      const patterns = [{ regex: formImportRegex(nested ? 1 : 0) }]
      const source = readFileSync(file, 'utf8')
      if (source.includes(htmlInjection)) offenders.push(`${file} uses ${htmlInjection}`)
      if (source.includes('.innerHTML')) offenders.push(`${file} uses innerHTML`)
      for (const spec of specs(source)) {
        if (specifierBlocked(patterns, spec)) offenders.push(`${file} -> ${spec}`)
        if (!spec.startsWith('.')) continue
        const rel = relative(packageRoot, resolve(dirname(file), spec))
        if (rel.startsWith('..') || isAbsolute(rel)) offenders.push(`${file} -> ${spec}`)
      }
    }
    expect(offenders).toEqual([])
  })
})

function specs(source: string): string[] {
  const stripped = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')
  const found: string[] = []
  const patterns = [
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /\bimport\s+['"]([^'"]+)['"]/g,
    /\b(?:import|export)\s+(?:type\s+)?[^'";]*?\sfrom\s*['"]([^'"]+)['"]/g,
  ]
  for (const pattern of patterns) {
    for (const match of stripped.matchAll(pattern)) {
      if (match[1]) found.push(match[1])
    }
  }
  return found
}
