import { describe, expect, it } from 'vitest'
import { compileNamePattern, extensionNameIssue, fieldNameIssue } from '../src/names.js'

describe('designer names', () => {
  it('rejects an unsafe field name', () => {
    expect(fieldNameIssue('__proto__')).toBe('Property name "__proto__" is not allowed')
    expect(fieldNameIssue('constructor')).toContain('constructor')
    expect(fieldNameIssue('prototype')).toContain('prototype')
    expect(fieldNameIssue('$select')).toContain('reserved')
    expect(fieldNameIssue('1bad')).toContain('must start')
    expect(fieldNameIssue('a'.repeat(64))).toContain('must start')
    expect(fieldNameIssue('city')).toBeUndefined()
    expect(fieldNameIssue('_ok')).toBeUndefined()
    expect(fieldNameIssue('city', /^c/)).toBeUndefined()
    expect(fieldNameIssue('city', /^z/)).toContain('host pattern')
  })

  it('rejects extension names that are short or shadow a built-in', () => {
    expect(extensionNameIssue('P', new Set())).toContain('lowercase')
    expect(extensionNameIssue('text', new Set(['text']))).toContain('shadows')
    expect(extensionNameIssue('phone', new Set(['text']))).toBeUndefined()
    expect(compileNamePattern(undefined)).toEqual({})
    expect(compileNamePattern('')).toEqual({})
    expect(compileNamePattern('(').error).toBe('Host name pattern is not a valid regular expression')
    expect(compileNamePattern('^c').pattern?.test('city')).toBe(true)
    expect(extensionNameIssue('Phone', new Set())).toContain('lowercase')
    expect(extensionNameIssue('phone!', new Set())).toContain('lowercase')
  })
})
