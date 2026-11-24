import { afterEach, describe, expect, it } from 'vitest'
import { clearFormModelCache, getFormModel, type FieldModel } from '../src/model.js'

afterEach(() => clearFormModelCache())

function modelOf(dataSchema: unknown, uiSchema: unknown = {}) {
  const model = getFormModel({ dataSchema, uiSchema, mode: 'edit', widgets: [], displays: [] })
  if (!model.ok) throw new Error(model.messages.join('; '))
  return model
}

function fieldOf(dataSchema: unknown, uiSchema: unknown, name: string): FieldModel {
  const field = modelOf(dataSchema, uiSchema).fields.find((item) => item.name === name)
  if (!field) throw new Error(`no field ${name}`)
  return field
}

const base = (properties: Record<string, unknown>) => ({ type: 'object', additionalProperties: false, properties })

describe('form model options', () => {
  it('hides a label when ui:label is false and reports a value that is not a boolean', () => {
    expect(fieldOf(base({ a: { type: 'string' } }), { a: { 'ui:label': false } }, 'a').showLabel).toBe(false)
    expect(fieldOf(base({ a: { type: 'string' } }), { a: { 'ui:label': 'no' } }, 'a').optionIssues).toContain('ui:label must be true or false')
  })

  it('orders, disables and names enum choices', () => {
    const schema = base({ pick: { type: 'string', enum: ['a', 'b', 'c'] } })
    const ui = { pick: { 'ui:enumOrder': ['c', 'a', '*'], 'ui:enumDisabled': ['b'], 'ui:enumNames': ['Alpha', 'Beta'] } }
    const options = fieldOf(schema, ui, 'pick').options
    expect(options.map((item) => item.value)).toEqual(['c', 'a', 'b'])
    expect(options.find((item) => item.value === 'b')?.disabled).toBe(true)
    expect(options.find((item) => item.value === 'a')?.label).toBe('Alpha')
    expect(options.find((item) => item.value === 'c')?.label).toBe('c')
  })

  it('reads a global option as the default and lets the field override it', () => {
    const schema = base({ a: { type: 'string' }, b: { type: 'string' } })
    const ui = { 'ui:globalOptions': { label: false }, b: { 'ui:label': true } }
    expect(fieldOf(schema, ui, 'a').showLabel).toBe(false)
    expect(fieldOf(schema, ui, 'b').showLabel).toBe(true)
  })

  it('reads an autocomplete hint and a placeholder', () => {
    const field = fieldOf(base({ a: { type: 'string' } }), { a: { 'ui:autocomplete': 'email', 'ui:placeholder': 'you@example.com' } }, 'a')
    expect(field.autocomplete).toBe('email')
    expect(field.placeholder).toBe('you@example.com')
  })

  it('names an unknown widget and falls back to the default control', () => {
    const field = fieldOf(base({ a: { type: 'string' } }), { a: { 'ui:widget': 'nothing-like-it' } }, 'a')
    expect(field.widgetIssue).toBeTruthy()
    expect(field.widget).toBe('text')
  })
})

describe('form model rules', () => {
  const schema = base({ kind: { type: 'string', enum: ['x', 'y'] }, size: { type: 'string' }, other: { type: 'string' } })

  it('accepts a rule built from all, any, or a single test', () => {
    const rule = (visibleWhen: unknown) => fieldOf(schema, { size: { 'ui:loomtiq': { visibleWhen } } }, 'size')
    expect(rule({ pointer: '/kind', op: 'eq', value: 'x' }).visibleIssue).toBeUndefined()
    expect(rule({ all: [{ pointer: '/kind', op: 'eq', value: 'x' }, { pointer: '/other', op: 'filled' }] }).visibleIssue).toBeUndefined()
    expect(rule({ any: [{ pointer: '/kind', op: 'ne', value: 'x' }] }).visibleIssue).toBeUndefined()
    expect(rule({ pointer: '/kind', op: 'in', value: 'x' }).visibleIssue).toBe('Visibility rule is invalid')
  })

  it('blocks a field whose ui:loomtiq document is invalid', () => {
    const field = fieldOf(schema, { size: { 'ui:loomtiq': { span: 9 } } }, 'size')
    expect(field.blocked).toBeTruthy()
  })

  it('reports a model that cannot be built', () => {
    const model = getFormModel({ dataSchema: { oneOf: [] }, uiSchema: {}, mode: 'edit', widgets: [], displays: [] })
    expect(model.ok).toBe(false)
    const broken = getFormModel({ dataSchema: base({ a: { type: 'string' } }), uiSchema: { 'ui:loomtiq': { version: 2 } }, mode: 'edit', widgets: [], displays: [] })
    expect(broken.ok).toBe(false)
  })
})

describe('line grid model', () => {
  const lines = base({
    lines: {
      type: 'array',
      items: { type: 'object', additionalProperties: false, properties: { qty: { type: 'integer' }, price: { type: 'integer' } } },
    },
  })

  it('labels computed columns and totals and reports an unknown operand', () => {
    const field = fieldOf(
      lines,
      {
        lines: {
          'ui:loomtiq': {
            grid: {
              columns: [{ field: 'qty' }, { field: 'price', display: 'nothing' }],
              computed: [
                { id: 'line', op: 'multiply', of: ['qty', 'price'] },
                { id: 'bad', label: 'Bad', op: 'multiply', of: ['qty', 'gone'] },
              ],
              totals: [{ column: 'line', op: 'sum' }],
            },
          },
        },
      },
      'lines',
    )
    expect(field.computed?.[0]).toMatchObject({ label: 'line', scale: 0 })
    expect(field.computed?.[1]?.issue).toBe('Unknown field "gone"')
    expect(field.totals?.[0]?.label).toBe('line')
    expect(field.columns?.[1]?.issue).toBeTruthy()
  })
})
