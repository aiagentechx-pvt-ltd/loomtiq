import { describe, expect, it } from 'vitest'
import { applyConditional } from '../src/condition.js'
import type { FieldModel } from '../src/model.js'
import type { ConditionalBranch } from '@loomtiq/schema-core'

function field(partial: Partial<FieldModel> = {}): FieldModel {
  return {
    pointer: '/food',
    name: 'food',
    schema: { type: 'string' },
    required: false,
    label: 'Food',
    widget: 'text',
    hostWidget: false,
    display: 'text',
    hostDisplay: false,
    readOnly: false,
    schemaReadOnly: false,
    disabled: false,
    hidden: false,
    span: 1,
    options: [],
    hasEmptyValue: false,
    autofocus: false,
    hideError: false,
    showLabel: true,
    markdownWarning: false,
    kind: 'string',
    fixedRows: false,
    addable: true,
    removable: true,
    orderable: true,
    optionIssues: [],
    tagRules: [],
    tagFallback: 'neutral',
    thresholds: { low: 0.7, mid: 0.85 },
    branches: [],
    conditionalOnly: false,
    ...partial,
  }
}

function arm(partial: Partial<ConditionalBranch> & Pick<ConditionalBranch, 'when' | 'schema'>): ConditionalBranch {
  return {
    parent: '',
    name: 'food',
    negate: false,
    required: false,
    added: true,
    ...partial,
  }
}

describe('applyConditional branches', () => {
  it('leaves a field with no arms unchanged', () => {
    const original = field()
    expect(applyConditional(original, {})).toBe(original)
    const conditional = field({ conditionalOnly: true })
    expect(applyConditional(conditional, {})).toBe(conditional)
    expect(applyConditional(conditional, {}).hidden).toBe(false)
  })

  it('reads a nested parent record', () => {
    const when = { properties: { kind: { const: 'a' } }, required: ['kind'] }
    const shown = applyConditional(
      field({
        pointer: '/bag/food',
        branches: [arm({ when, schema: { type: 'string', enum: ['x'] } })],
      }),
      { bag: { kind: 'a' } },
    )
    expect(shown.hidden).toBe(false)
    expect(shown.options.map((option) => option.label)).toEqual(['x'])
    expect(shown.options[0]?.disabled).toBe(false)
    expect(shown.widget).toBe('select')
    const missing = applyConditional(
      field({
        pointer: '/bag/food',
        branches: [arm({ when: { type: 'object' }, schema: { enum: ['x'] } })],
      }),
      { bag: undefined },
    )
    expect(missing.options.map((option) => option.label)).toEqual(['x'])
  })

  it('hides a conditional-only field when the arm does not match', () => {
    const shown = applyConditional(
      field({
        conditionalOnly: true,
        branches: [arm({ when: { properties: { kind: { const: 'a' } } }, schema: { enum: ['x'] } })],
      }),
      { kind: 'b' },
    )
    expect(shown.hidden).toBe(true)
  })

  it('shows an else arm when the if schema does not match', () => {
    const when = { properties: { kind: { const: 'a' } }, required: ['kind'] }
    const branch = arm({ negate: true, when, schema: { enum: ['no'] }, required: true })
    const shown = applyConditional(field({ branches: [branch] }), { kind: 'b' })
    expect(shown.options.map((option) => option.label)).toEqual(['no'])
    expect(shown.required).toBe(true)
    const matched = applyConditional(field({ branches: [branch] }), { kind: 'a' })
    expect(matched.options).toEqual([])
    const original = field({ branches: [arm({ when, schema: { enum: ['x'] } })] })
    expect(applyConditional(original, {})).toBe(original)
  })

  it('warns when a condition cannot be checked', () => {
    const shown = applyConditional(
      field({
        conditionalOnly: true,
        branches: [arm({ when: { pattern: '[' }, schema: { type: 'string' } })],
      }),
      {},
    )
    expect(shown.hidden).toBe(false)
    expect(shown.optionIssues).toContain('This condition could not be checked')
  })

  it('does not repeat a warning that is already shown', () => {
    const shown = applyConditional(
      field({
        optionIssues: ['This condition could not be checked'],
        branches: [arm({ when: { pattern: '[' }, schema: { type: 'string' } })],
      }),
      {},
    )
    expect(shown.optionIssues).toEqual(['This condition could not be checked'])
  })

  it('turns disagreeing arms into a text field for select, radio, and checkboxes', () => {
    const branches = [
      arm({ when: { const: 1 }, schema: { enum: ['a'] } }),
      arm({ when: { const: 1 }, schema: { enum: ['b'] } }),
    ]
    for (const widget of ['select', 'radio', 'checkboxes'] as const) {
      const shown = applyConditional(field({ widget, branches }), 1)
      expect(shown.widget).toBe('text')
      expect(shown.options).toEqual([])
      expect(shown.optionIssues).toContain('These conditions disagree on the allowed values')
    }
    const kept = applyConditional(field({ widget: 'textarea', branches }), 1)
    expect(kept.widget).toBe('textarea')
  })

  it('treats schemas that cannot be canonicalised as a disagreement', () => {
    const bad = { gone: undefined }
    const shown = applyConditional(
      field({
        branches: [arm({ when: { const: 1 }, schema: bad }), arm({ when: { const: 1 }, schema: { type: 'string' } })],
      }),
      1,
    )
    expect(shown.optionIssues).toContain('These conditions disagree on the allowed values')
  })

  it('labels number, boolean, and object enum values', () => {
    const shown = applyConditional(
      field({
        branches: [arm({ when: { const: 1 }, schema: { enum: [2, true, { city: 'Dock' }] } })],
      }),
      1,
    )
    expect(shown.options.map((option) => option.label)).toEqual(['2', 'true', ''])
    expect(shown.required).toBe(false)
    expect(shown.options[0]?.disabled).toBe(false)
  })

  it('applies two identical arms once and does not invent a disagreement', () => {
    const schema = { enum: ['a'] }
    const shown = applyConditional(
      field({
        branches: [
          arm({ when: { const: 1 }, schema, required: false }),
          arm({ when: { const: 1 }, schema, required: true }),
        ],
      }),
      1,
    )
    expect(shown.optionIssues).not.toContain('These conditions disagree on the allowed values')
    expect(shown.required).toBe(true)
    expect(shown.options.map((option) => option.label)).toEqual(['a'])
    const single = applyConditional(
      field({ branches: [arm({ when: { const: 1 }, schema: { gone: undefined } as Record<string, unknown> })] }),
      1,
    )
    expect(single.optionIssues).not.toContain('These conditions disagree on the allowed values')
    const second = applyConditional(
      field({
        branches: [
          arm({ when: { const: 1 }, schema: { type: 'string' } }),
          arm({ when: { const: 1 }, schema: { gone: undefined } as Record<string, unknown> }),
        ],
      }),
      1,
    )
    expect(second.optionIssues).toContain('These conditions disagree on the allowed values')
    const prose = applyConditional(
      field({
        widget: 'textarea',
        branches: [arm({ when: { const: 1 }, schema: { enum: ['a'] } })],
      }),
      1,
    )
    expect(prose.widget).toBe('textarea')
  })

  it('keeps the field options when the active arm has no enum', () => {
    const shown = applyConditional(
      field({
        options: [{ value: 'a', label: 'A', disabled: false, raw: 'a' }],
        branches: [arm({ when: { const: 1 }, schema: { type: 'string' }, required: false })],
        required: true,
      }),
      1,
    )
    expect(shown.options).toHaveLength(1)
    expect(shown.widget).toBe('text')
    expect(shown.required).toBe(true)
  })
})
