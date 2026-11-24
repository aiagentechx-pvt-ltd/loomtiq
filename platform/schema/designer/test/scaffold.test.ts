import { readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { designerImportRegex, importOffenders, specifierBlocked } from '../../scripts/import-policy.mjs'

describe('@loomtiq/schema-designer imports', () => {
  it('allows react, the lmtq package roots, and relative modules, and blocks host imports', () => {
    const patterns = [{ regex: designerImportRegex(0) }]
    for (const spec of ['react', 'react-dom', 'react/jsx-runtime', '@loomtiq/schema-core', '@loomtiq/schema-form', '@loomtiq/schema-grid', './index.js']) {
      expect(specifierBlocked(patterns, spec), spec).toBe(false)
    }
    expect(specifierBlocked(patterns, 'host-app-sdk')).toBe(true)
    expect(specifierBlocked(patterns, '@loomtiq/schema-core/src/index.ts')).toBe(true)
    expect(specifierBlocked(patterns, 'antd')).toBe(false)
    expect(specifierBlocked(patterns, '@dnd-kit/core')).toBe(false)
    expect(specifierBlocked(patterns, '@dnd-kit/sortable')).toBe(false)
    expect(specifierBlocked(patterns, '@dnd-kit/react')).toBe(true)
    expect(specifierBlocked(patterns, '@dnd-kit/utilities')).toBe(true)
    expect(specifierBlocked(patterns, '@dnd-kit/core/src/index')).toBe(true)
    const packageRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
    expect(importOffenders(packageRoot, patterns)).toEqual([])
  })

  it('keeps the designer out of the form and grid renderers', () => {
    const root = join(dirname(fileURLToPath(import.meta.url)), '../../')
    const hits: string[] = []
    for (const packageName of ['form', 'grid']) {
      const dir = join(root, packageName, 'src')
      for (const file of sourceFiles(dir)) {
        const source = readFileSync(file, 'utf8')
        if (source.includes('@loomtiq/schema-designer')) hits.push(file)
      }
    }
    expect(hits).toEqual([])
  })
})

function sourceFiles(dir: string): string[] {
  const found: string[] = []
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry)
    if (statSync(path).isDirectory()) found.push(...sourceFiles(path))
    else if (entry.endsWith('.ts') || entry.endsWith('.tsx')) found.push(path)
  }
  return found
}
