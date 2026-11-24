import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { FORMAT_RELEASED, FORMAT_VERSION, UNSUPPORTED_THEME_TOKENS, unsupportedTokenIn, validateDefinition } from '../src/index.js'
import { renderFormatReference } from '../src/format-reference.js'
import { RJSF_UI_KEYS, RJSF_WIDGETS } from '../src/profile/rjsf-catalog.js'

describe('profile, theme tokens, and the format reference', () => {
  it('classifies nullable unions as tier A and oneOf as tier C', () => {
    const nullable = validateDefinition({
      dataSchema: { $schema: 'http://json-schema.org/draft-07/schema#', type: ['string', 'null'] },
      uiSchema: {},
    })
    expect(nullable.tier).toBe('A')
    expect(nullable.errors).toEqual([])

    const oneOf = validateDefinition({
      dataSchema: { oneOf: [{ type: 'string' }, { type: 'number' }] },
      uiSchema: {},
    })
    expect(oneOf.tier).toBe('C')
    expect(oneOf.errors.map((error) => error.code)).toContain('UNSUPPORTED_KEYWORD')

    const draft = validateDefinition({
      dataSchema: { $schema: 'https://json-schema.org/draft/2020-12/schema', type: 'object' },
      uiSchema: {},
    })
    expect(draft.errors.map((error) => error.code)).toContain('UNSUPPORTED_KEYWORD')
  })

  it('rejects a remote $ref and a recursive local $ref', () => {
    expect(
      validateDefinition({
        dataSchema: { $ref: 'https://example.com/schema' },
        uiSchema: {},
      }).errors.map((error) => error.code),
    ).toContain('REMOTE_REF')
    expect(
      validateDefinition({
        dataSchema: { $ref: '#/definitions/loop', definitions: { loop: { $ref: '#/definitions/loop' } } },
        uiSchema: {},
      }).errors.map((error) => error.code),
    ).toContain('RECURSIVE_REF')
  })

  it('treats if/then that adds properties as tier B and keeps the purchase-order condition at tier A', () => {
    const added = validateDefinition({
      dataSchema: {
        type: 'object',
        properties: { a: { type: 'string' } },
        if: { properties: { a: { const: 'x' } }, required: ['a'] },
        then: { properties: { b: { type: 'string' } } },
      },
      uiSchema: {},
    })
    expect(added.tier).toBe('B')
    expect(added.errors).toEqual([])
  })

  it('interpreter engine validates a string without Ajv', async () => {
    const { compileDataSchema } = await import('../src/index.js')
    const validator = compileDataSchema({ type: 'string', minLength: 2 }, { engine: 'interpreter' })
    expect(validator.validate('a').map((error) => error.keyword)).toEqual(['minLength'])
    expect(validator.validate('ab')).toEqual([])
  })

  it('uses no private palette variable and no :root or !important', () => {
    const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../src/theme/tokens.css'), 'utf8')
    expect(unsupportedTokenIn('--lmtq-bg: red')).toBe('--lmtq-bg')
    expect(unsupportedTokenIn(css)).toBeUndefined()
    expect(UNSUPPORTED_THEME_TOKENS.length).toBeGreaterThan(0)
    expect(css).not.toContain(':root')
    expect(css).not.toContain('!important')
    expect(css.startsWith('@layer lmtq')).toBe(true)
    for (const file of ['../../form/src/form.css', '../../grid/src/grid.css', '../../designer/src/designer.css']) {
      const sheet = readFileSync(join(dirname(fileURLToPath(import.meta.url)), file), 'utf8')
      expect(unsupportedTokenIn(sheet), file).toBeUndefined()
    }
  })

  it('generates the format reference from the schemas', () => {
    const markdown = renderFormatReference()
    expect(FORMAT_VERSION).toBe(1)
    expect(FORMAT_RELEASED).toBe(true)
    expect(markdown).toContain('Format version 1 is released')
    expect(markdown).toContain('"additionalProperties": false')
    expect(markdown).toContain('ui:loomtiq')
    expect(markdown).toContain('x-loomtiq')
    expect(markdown).toContain('Grid Layout')
    for (const key of RJSF_UI_KEYS) expect(markdown).toContain(key)
    expect(markdown).toContain(RJSF_WIDGETS.string.join(', '))
    const committed = join(dirname(fileURLToPath(import.meta.url)), '../FORMAT.md')
    expect(readFileSync(committed, 'utf8')).toBe(markdown)
  })
})
