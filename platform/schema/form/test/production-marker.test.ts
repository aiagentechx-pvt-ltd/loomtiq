import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'
import { describe, expect, it } from 'vitest'

const packageRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

describe('production alt marker', () => {
  it('guards the alt-date marker when process is missing in the built output', () => {
    const source = readFileSync(join(packageRoot, 'dist/widgets.js'), 'utf8')
    const marker = 'return typeof process'
    const start = source.indexOf(marker)
    expect(start).toBeGreaterThan(-1)
    const end = source.indexOf('?', start)
    const expression = source.slice(start + 'return '.length, end)
    const missing = vm.createContext({ widget: 'alt-date' })
    expect(vm.runInContext(expression, missing)).toBe(false)
    const present = vm.createContext({ widget: 'alt-date', process: { env: { NODE_ENV: 'production' } } })
    expect(vm.runInContext(expression, present)).toBe(false)
    const dev = vm.createContext({ widget: 'alt-date', process: { env: { NODE_ENV: 'development' } } })
    expect(vm.runInContext(expression, dev)).toBe(true)
  })
})