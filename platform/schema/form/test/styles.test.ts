import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../src/form.css'), 'utf8')

describe('form stylesheet', () => {
  it('scopes every rule under .lmtq-root inside @layer lmtq and uses antd tokens', () => {
    expect(css.startsWith('@layer lmtq')).toBe(true)
    expect(css.includes('!important')).toBe(false)
    expect(css.includes(':root')).toBe(false)
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    const variables = css.match(/--[A-Za-z0-9-]+/g) ?? []
    for (const variable of variables) expect(variable.startsWith('--ant-'), variable).toBe(true)
    const classes = css.match(/\.([A-Za-z_][\w-]*)/g) ?? []
    for (const name of classes) expect(name.startsWith('.lmtq-')).toBe(true)
    for (const selector of ruleSelectors(css)) {
      expect(selector.includes('.lmtq-root') || selector.includes('.lmtq-antd'), selector).toBe(true)
    }
  })
})

function ruleSelectors(source: string): string[] {
  const stripped = source.replace(/\/\*[\s\S]*?\*\//g, '')
  const found: string[] = []
  for (const match of stripped.matchAll(/([^{}@]+)\{/g)) {
    const selector = match[1]?.replace(/\s+/g, ' ').trim()
    const start = match.index ?? 0
    if (!selector || selector.startsWith('@') || stripped[start - 1] === '@') continue
    found.push(selector)
  }
  return found
}
