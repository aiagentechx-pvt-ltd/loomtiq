import { readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { coreImportRegex, specifierBlocked } from '../../scripts/import-policy.mjs'

const packageRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const sourceRoot = join(packageRoot, 'src')
const htmlInjection = 'dangerously' + 'SetInnerHTML'

/** A relative specifier may not leave the package that contains `fromFile`. */
export function isAllowedCoreImport(spec: string, fromFile: string): boolean {
  if (spec === 'ajv' || spec.startsWith('ajv/')) return true
  if (spec === 'ajv-formats' || spec.startsWith('ajv-formats/')) return true
  if (spec === 'zod' || spec.startsWith('zod/')) return true
  if (spec === '@loomtiq/money') return true
  if (!spec.startsWith('.')) return false
  const target = resolve(dirname(fromFile), spec)
  const rel = relative(packageRoot, target)
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

function sourceFiles(dir: string): string[] {
  const found: string[] = []
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry)
    if (statSync(path).isDirectory()) found.push(...sourceFiles(path))
    else if (entry.endsWith('.ts')) found.push(path)
  }
  return found
}

function specifiersIn(source: string): string[] {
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

describe('core import allow-list', () => {
  it('extracts static, dynamic, require, side-effect, and multi-line imports', () => {
    const sample = [
      "import { z } from 'zod'",
      'import {',
      '  Ajv,',
      "} from 'ajv'",
      "import 'ajv-formats'",
      "export type { X } from './types.js'",
      "const react = import(",
      "  'react/jsx-runtime'",
      ')',
      "const fs = require('node:fs')",
    ].join('\n')
    expect(specifiersIn(sample)).toEqual([
      'react/jsx-runtime',
      'node:fs',
      'ajv-formats',
      'zod',
      'ajv',
      './types.js',
    ])
  })

  it('allows only ajv, ajv-formats, zod, @loomtiq/money, and relative modules inside this package', () => {
    const from = join(sourceRoot, 'index.ts')
    expect(isAllowedCoreImport('ajv', from)).toBe(true)
    expect(isAllowedCoreImport('ajv/dist/ajv.js', from)).toBe(true)
    expect(isAllowedCoreImport('zod', from)).toBe(true)
    expect(isAllowedCoreImport('@loomtiq/money', from)).toBe(true)
    expect(isAllowedCoreImport('@loomtiq/money/columns', from)).toBe(false)
    expect(isAllowedCoreImport('./json.js', from)).toBe(true)
    expect(isAllowedCoreImport('../project.json', from)).toBe(true)
    expect(isAllowedCoreImport('../../grid/src/index.js', from)).toBe(false)
    expect(isAllowedCoreImport('./../../grid/src/index.js', from)).toBe(false)
    expect(isAllowedCoreImport('.././../../grid/src/index.js', from)).toBe(false)
    expect(isAllowedCoreImport('../src/../../grid/src/index.js', from)).toBe(false)
    const coreRule = [{ regex: coreImportRegex(1) }]
    expect(specifierBlocked(coreRule, '.././../../grid/src/index.js')).toBe(true)
    expect(specifierBlocked(coreRule, './json.js')).toBe(false)
    expect(specifierBlocked(coreRule, 'host-app-sdk')).toBe(true)
    for (const banned of ['react', 'react/jsx-runtime', 'react-dom', 'node:fs', 'fs', '@scope/pkg']) {
      expect(isAllowedCoreImport(banned, from)).toBe(false)
    }
  })

  it('scans core source against the allow-list', () => {
    const offenders: string[] = []
    for (const file of sourceFiles(sourceRoot)) {
      const text = readFileSync(file, 'utf8')
      if (text.includes(htmlInjection) || text.includes('HTMLElement') || text.includes('document.')) offenders.push(file)
      for (const spec of specifiersIn(text)) {
        if (!isAllowedCoreImport(spec, file)) offenders.push(`${file} -> ${spec}`)
      }
    }
    expect(offenders).toEqual([])
  })

  it('builds against ES2022 without the DOM library or ambient types', () => {
    const read = (name: string) =>
      JSON.parse(readFileSync(join(packageRoot, name), 'utf8')) as { compilerOptions: { lib?: string[]; types?: string[] } }
    expect(read('tsconfig.json').compilerOptions.lib ?? ['ES2022']).not.toContain('DOM')
    expect(read('tsconfig.json').compilerOptions.lib?.map((name) => name.toLowerCase())).toEqual(['es2022'])
    expect(read('tsconfig.build.json').compilerOptions.types).toEqual([])
  })

  it('does not import a UI library', () => {
    const offenders: string[] = []
    for (const file of sourceFiles(sourceRoot)) {
      for (const spec of specifiersIn(readFileSync(file, 'utf8'))) {
        if (/^(react|react-dom|antd)(\/|$)/.test(spec)) offenders.push(`${file} -> ${spec}`)
      }
    }
    expect(offenders).toEqual([])
  })
})
