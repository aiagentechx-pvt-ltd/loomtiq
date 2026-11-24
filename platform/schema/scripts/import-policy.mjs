import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, isAbsolute, relative, resolve } from 'node:path'

/**
 * Import allow-lists shared by eslint and the package import tests.
 * `maxParents` is how many `..` segments a file may climb before it leaves
 * the package root. `./` between them still counts.
 */

function ups(count) {
  return `(?:(?:\\./)*\\.\\./(?:\\./)*){${count}}`
}

/** Matches import specifiers core must reject. */
export function coreImportRegex(maxParents) {
  const relative = `(?!.*${ups(maxParents + 1)})(?:\\./|\\.\\./).+`
  const allowed = `(?:${relative}|ajv(?:/.*)?|ajv-formats(?:/.*)?|zod(?:/.*)?|@loomtiq/money)`
  return `^(?!${allowed}$).*`
}

const GRID_PACKAGES = [
  'react',
  'react-dom',
  'antd',
  'dayjs',
  '@tanstack/react-table',
  '@tanstack/react-virtual',
  '@loomtiq/schema-core',
]

/**
 * Grid may import React (peer), react-dom (peer), antd (peer), dayjs, TanStack Table,
 * TanStack Virtual, `@loomtiq/schema-core`, the `@loomtiq/decimal` and `@loomtiq/money` roots, and relative modules that stay inside the package.
 * `maxParents` is how many `..` segments a file may climb. Top-level `src` files use 0.
 */
export function gridImportRegex(maxParents) {
  const relative = `(?!.*${ups(maxParents + 1)})(?:\\./|\\.\\./).+`
  const names = GRID_PACKAGES.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')
  // Package subpaths such as react/jsx-runtime stay allowed. Deep source
  // imports such as @loomtiq/schema-core/src/... do not.
  const subpath = `(?:/(?!src(?:/|$)).+)?`
  const allowed = `(?:${relative}|@loomtiq/(?:decimal|money)|(?:${names})${subpath})`
  return `^(?!${allowed}$).*`
}

const FORM_WITH_SUBPATH = ['react', 'react-dom', 'react-hook-form', 'antd', 'dayjs', '@tanstack/react-virtual']
const FORM_ROOT_ONLY = ['@loomtiq/decimal', '@loomtiq/money', '@loomtiq/schema-core', '@loomtiq/schema-grid']

/**
 * Form may import React (peer), react-dom (peer), react-hook-form, antd (peer),
 * dayjs, @tanstack/react-virtual (line-item virtualisation), the lmtq-core and
 * lmtq-grid package roots, and relative modules inside the package.
 * Subpaths of lmtq-core and lmtq-grid are rejected. react/jsx-runtime stays allowed.
 */
export function formImportRegex(maxParents) {
  const relative = `(?!.*${ups(maxParents + 1)})(?:\\./|\\.\\./).+`
  const escape = (name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const roots = FORM_ROOT_ONLY.map(escape).join('|')
  const subNames = FORM_WITH_SUBPATH.map(escape).join('|')
  const subpath = `(?:/(?!src(?:/|$)|dist(?:/|$)).+)?`
  const allowed = `(?:${relative}|(?:${roots})|(?:${subNames})${subpath})`
  return `^(?!${allowed}$).*`
}

const DESIGNER_SUBPATH = ['react', 'react-dom', 'antd', '@dnd-kit/core', '@dnd-kit/sortable']
const DESIGNER_ROOT = ['@loomtiq/schema-core', '@loomtiq/schema-form', '@loomtiq/schema-grid']

/**
 * Designer may import React (peer), react-dom (peer), antd (peer), @dnd-kit/core 6.3.1,
 * @dnd-kit/sortable 10.0.0, the lmtq package roots, and relative modules inside
 * the package. Subpaths of the lmtq packages, and @dnd-kit/react, are rejected.
 */
export function designerImportRegex(maxParents) {
  const relative = `(?!.*${ups(maxParents + 1)})(?:\\./|\\.\\./).+`
  const escape = (name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const roots = DESIGNER_ROOT.map(escape).join('|')
  const subs = DESIGNER_SUBPATH.map(escape).join('|')
  const subpath = `(?:/(?!src(?:/|$)|dist(?:/|$)).+)?`
  const allowed = `(?:${relative}|(?:${roots})|(?:${subs})${subpath})`
  return `^(?!${allowed}$).*`
}

export function designerImportPatterns(maxParents) {
  return [
    {
      regex: designerImportRegex(maxParents),
      message:
        'Designer may import only react, react-dom, antd, @dnd-kit/core, @dnd-kit/sortable, the lmtq package roots, and relative modules inside this package.',
    },
  ]
}

/** Matches import specifiers the designer must reject. */
export function hostImportPatterns(maxParents) {
  return [
    {
      regex: ups(maxParents + 1),
      message: 'Relative imports must stay inside this package.',
    },
    {
      regex: '^(?!@loomtiq(?:/|$)|(?:\\./|\\.\\./)).*',
      message: 'Packages may import @loomtiq and relative modules inside the package, not a host application.',
    },
  ]
}

export function specifierBlocked(patterns, spec) {
  return patterns.some((pattern) => new RegExp(pattern.regex ?? pattern).test(spec))
}

export function specifiersIn(source) {
  const stripped = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')
  const found = []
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

export function sourceFiles(dir) {
  const found = []
  for (const entry of readdirSync(dir)) {
    const path = resolve(dir, entry)
    if (statSync(path).isDirectory()) found.push(...sourceFiles(path))
    else if (entry.endsWith('.ts') || entry.endsWith('.tsx')) found.push(path)
  }
  return found
}

export function importOffenders(packageRoot, patterns) {
  const offenders = []
  for (const file of sourceFiles(resolve(packageRoot, 'src'))) {
    for (const spec of specifiersIn(readFileSync(file, 'utf8'))) {
      if (specifierBlocked(patterns, spec)) offenders.push(`${file} -> ${spec}`)
      if (!spec.startsWith('.')) continue
      const rel = relative(packageRoot, resolve(dirname(file), spec))
      if (rel.startsWith('..') || isAbsolute(rel)) offenders.push(`${file} -> ${spec}`)
    }
  }
  return offenders
}
