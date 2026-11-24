import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const schemaRoot = join(dirname(fileURLToPath(import.meta.url)), '../..')
const roots = ['core', 'form', 'grid', 'designer'].map((name) => join(schemaRoot, name, 'src'))

function files(dir: string): string[] {
  const found: string[] = []
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) found.push(...files(path))
    else if (name.endsWith('.ts') || name.endsWith('.tsx')) found.push(path)
  }
  return found
}

describe('engine path', () => {
  it('has no eval, Function constructor, or string timer', () => {
    const hits: string[] = []
    for (const path of roots.flatMap((dir) => files(dir))) {
      const source = readFileSync(path, 'utf8')
      if (/\beval\s*\(/.test(source)) hits.push(`${path} eval`)
      if (/\bnew\s+Function\b/.test(source)) hits.push(`${path} new Function`)
      if (/\bFunction\s*\(/.test(source)) hits.push(`${path} Function(`)
      if (/setTimeout\s*\(\s*['"`]/.test(source) || /setInterval\s*\(\s*['"`]/.test(source)) hits.push(`${path} string timer`)
    }
    expect(hits).toEqual([])
  })
})