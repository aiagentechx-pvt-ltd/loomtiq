// @vitest-environment jsdom
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { localDateTimeToOffset } from '../src/datetime.js'
import { omitOptionalReadOnly, splitDraft } from '../src/defaults.js'
import { SizedCell } from '../src/display.js'
import { formatDateValue, rowErrorCount } from '../src/format.js'
import { SchemaForm } from '../src/index.js'
import { layoutKey } from '../src/layout-key.js'
import { onGridKey, remember } from '../src/lines.js'
import { clearFormModelCache, flatFields, formModelCacheSize, getFormModel } from '../src/model.js'
import { jsonType, plainCopy, toFormValue } from '../src/plain.js'
import type { FieldModel } from '../src/model.js'
import type { HostWidgetProps } from '../src/types.js'
import { matchesAtom, writePath } from '../src/values.js'
import { coerceValue } from '../src/widgets.js'

const datetimeUrl = pathToFileURL(join(import.meta.dirname, '..', 'src', 'datetime.ts')).href
const dateFormatUrl = pathToFileURL(join(import.meta.dirname, '..', 'src', 'date-format.ts')).href

afterEach(() => {
  cleanup()
  clearFormModelCache()
})

function asField(partial: Partial<FieldModel>): FieldModel {
  return {
    hasEmptyValue: false,
    widget: 'text',
    options: [],
    kind: 'string',
    schema: {},
    hideError: false,
    ...partial,
  } as FieldModel
}

describe('datetime and defaults', () => {
  it('does not parse a datetime that is not datetime-local', () => {
    expect(localDateTimeToOffset('2026-10-29 10:30')).toBe('2026-10-29 10:30')
    expect(localDateTimeToOffset('2026-99-99T99:99')).toBe('2026-99-99T99:99')
  })

  it('keeps a zoneless datetime-local value in the gap where local time does not exist', () => {
    const output = execFileSync(process.execPath, ['--experimental-strip-types', '-e', `const { offsetDateTimeToLocal } = await import('${datetimeUrl}'); process.stdout.write(offsetDateTimeToLocal('2026-03-08T02:30:00'))`], {
      cwd: process.cwd(),
      env: { ...process.env, TZ: 'America/New_York' },
      encoding: 'utf8',
    })
    expect(output).toBe('2026-03-08T02:30')
  })

  it('names a draft that is not an object and still omits only a matching default', () => {
    const split = splitDraft({ type: 'object', properties: { title: { type: 'string' } } }, 'nope')
    expect(split.unplaced).toContain('(draft is not an object)')
    const schema = { type: 'object', properties: { note: { type: 'string', readOnly: true, default: 'keep' }, free: { type: 'string', readOnly: true } } }
    expect(omitOptionalReadOnly(schema, 'raw')).toBe('raw')
    expect(omitOptionalReadOnly(schema, { note: 'keep', free: 'stay' })).toEqual({ free: 'stay' })
    expect(omitOptionalReadOnly(schema, { note: 'changed', free: 'stay' })).toMatchObject({ note: 'changed', free: 'stay' })
  })
})

describe('shaping helpers', () => {
  it('copies arrays, skips undefined children, and reads union types', () => {
    expect(jsonType({ type: ['string', 'null'] })).toBe('string')
    expect(jsonType({ properties: { a: { type: 'string' } } })).toBe('object')
    const copied = plainCopy({ keep: 1, gone: undefined, rows: [{ n: 2 }] }) as { keep: number; rows: { n: number }[] }
    expect(Object.hasOwn(copied, 'gone')).toBe(false)
    expect(copied.rows[0]?.n).toBe(2)
    expect(Array.isArray(toFormValue([{ a: 1 }]))).toBe(true)
  })

  it('treats -0 as zero, an empty array as empty, and refuses to invent missing parents', () => {
    expect(matchesAtom({ pointer: '/n', op: 'eq', value: 0 }, { n: -0 })).toBe(true)
    expect(matchesAtom({ pointer: '/tags', op: 'empty' }, { tags: [] })).toBe(true)
    expect(matchesAtom({ pointer: '/tags', op: 'filled' }, { tags: ['a'] })).toBe(true)
    const record = { title: 'A' }
    writePath(record, '', 'x')
    expect(Object.hasOwn(record, '')).toBe(false)
    writePath('raw', '/title', 'B')
    writePath(record, '/address/city', 'Riverside')
    writePath(record, '/lines/0/sku', 'S')
    const rows = { lines: ['S'] }
    writePath(rows, '/lines/0', 'T')
    expect(rows.lines[0]).toBe('T')
    writePath(record, '/title', undefined)
    expect(Object.hasOwn(record, 'title')).toBe(false)
    expect(record).not.toMatchObject({ address: { city: 'Riverside' } })
  })

  it('stamps distinct invalid objects and reuses the stamp for the same one', () => {
    const left: { self?: unknown } = {}
    left.self = left
    const right: { self?: unknown } = {}
    right.self = right
    const once = layoutKey({ dataSchema: left, uiSchema: {}, mode: 'edit', widgetNames: '', displayNames: '' })
    const again = layoutKey({ dataSchema: left, uiSchema: {}, mode: 'edit', widgetNames: '', displayNames: '' })
    const other = layoutKey({ dataSchema: right, uiSchema: {}, mode: 'edit', widgetNames: '', displayNames: '' })
    expect(once).toBe(again)
    expect(once).not.toBe(other)
  })

  it('ignores a row error whose pointer is outside the array', () => {
    const errors = [
      { pointer: '/lines/2/sku', keyword: 'minLength', message: 'x', params: {} },
      { pointer: '/linesX9/sku', keyword: 'minLength', message: 'x', params: {} },
    ]
    expect(rowErrorCount(errors, '/lines')).toBe(1)
    expect(formatDateValue('', 'medium')).toBe('\u2013')
  })
})

describe('widgets', () => {
  it('coerces empty, enum, and numeric values', () => {
    expect(coerceValue(asField({ hasEmptyValue: true, emptyValue: 'blank' }), '')).toBe('blank')
    expect(coerceValue(asField({ options: [{ value: '1', label: 'One', raw: 1, disabled: false }] }), '1')).toBe(1)
    expect(coerceValue(asField({ kind: 'number' }), '2')).toBe(2)
    expect(coerceValue(asField({ kind: 'number' }), 3)).toBe(3)
    expect(coerceValue(asField({ kind: 'number' }), Number.NaN)).toBeUndefined()
    expect(coerceValue(asField({ kind: 'number' }), true)).toBe(true)
    expect(coerceValue(asField({ kind: 'number' }), 'abc')).toBe('abc')
  })

  it('renders a host widget, a missing host, lookup, money, time, and described inputs', () => {
    function Host(props: HostWidgetProps) {
      return <p>HOST-{String(props.value)}</p>
    }
    const data = {
      type: 'object',
      additionalProperties: false,
      properties: {
        custom: { type: 'string', title: 'Custom' },
        missing: { type: 'string', title: 'Missing' },
        look: { type: 'string', title: 'Look', 'x-loomtiq': { lookup: { source: 'suppliers', valueColumn: 'id' } } },
        amount: { type: 'string', title: 'Amount', pattern: '^-?(0|[1-9][0-9]*)(\\.[0-9]{1,2})?$', 'x-loomtiq': { type: 'money', scale: 2 } },
        when: { type: 'string', title: 'When', format: 'time' },
        tel: { type: 'string', title: 'Tel' },
        qty: { type: 'number', title: 'Qty' },
        note: { type: 'string', title: 'Note', description: 'Helpful' },
        quiet: { type: 'string', title: 'Quiet' },
      },
    }
    render(
      <SchemaForm
        dataSchema={data}
        uiSchema={{
          custom: { 'ui:widget': 'mine' },
          missing: { 'ui:widget': 'other' },
          look: { 'ui:loomtiq': { widget: 'dataset-lookup', source: 'suppliers', valueColumn: 'id', labelColumn: 'name' } },
          amount: { 'ui:loomtiq': { widget: 'money' } },
          tel: { 'ui:inputType': 'tel' },
          qty: { 'ui:widget': 'updown' },
          note: { 'ui:help': 'More help' },
          quiet: { 'ui:hideError': true },
        }}
        widgets={{ mine: Host, other: undefined as never }}
        value={{ custom: 'Z', amount: '1.00', when: '10:30', qty: 1, note: 'n', quiet: 'q', tel: '1' }}
      />,
    )
    expect(screen.getByText('HOST-Z')).toBeTruthy()
    expect(screen.getAllByText('Widget "other" is not available').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Lookup not configured').length).toBeGreaterThan(0)
    expect(document.body.textContent).toContain('Missing currency code')
    expect(screen.getByLabelText('When').closest('.ant-picker')).toBeTruthy()
    expect(screen.getByLabelText('Tel')).toHaveAttribute('type', 'tel')
    expect(screen.getByLabelText('Qty').closest('.ant-input-number')).toBeTruthy()
    expect(screen.getByLabelText('Qty')).toHaveValue('1')
    expect(screen.getByLabelText('Note').getAttribute('aria-describedby')).toContain('-help')
    expect(screen.getByLabelText('Note').getAttribute('aria-describedby')).toContain('-error')
    expect(screen.getByLabelText('Quiet').getAttribute('aria-describedby') ?? '').not.toContain('-error')
  })
})

describe('line items', () => {
  const lineSchema = {
    type: 'object',
    additionalProperties: false,
    properties: {
      currency: { type: 'string', default: 'USD' },
      lines: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            qty: { type: 'string', title: 'Qty', pattern: '^-?(0|[1-9][0-9]*)(\\.[0-9]{1,2})?$', 'x-loomtiq': { type: 'decimal', scale: 2 } },
            price: {
              type: 'string',
              title: 'Price',
              readOnly: true,
              pattern: '^-?(0|[1-9][0-9]*)(\\.[0-9]{1,2})?$',
              'x-loomtiq': { type: 'money', scale: 2, currencyPointer: '/currency' },
            },
            note: { type: 'string', title: 'Note' },
          },
        },
      },
    },
  }

  it('gives rows stable ids and shows computed columns', () => {
    render(
      <SchemaForm
        dataSchema={lineSchema}
        uiSchema={{
          lines: {
            'ui:loomtiq': {
              grid: {
                columns: [
                  { field: 'qty' },
                  { field: 'price', display: 'currency' },
                  { field: 'gone' },
                ],
                computed: [
                  { id: 'line', label: 'Line', op: 'multiply', of: ['qty', 'price'] },
                  { id: 'money', label: 'Money', op: 'multiply', of: ['qty', 'price'], display: 'currency' },
                  { id: 'bad', label: 'Bad', op: 'multiply', of: ['nope', 'price'] },
                ],
                totals: [
                  { column: 'line', op: 'sum', label: 'Line sum' },
                  { column: 'note', op: 'min', label: 'Note min' },
                ],
              },
            },
          },
        }}
        value={{ currency: 'USD', lines: [{ qty: '1.50', price: '1.25' }, null, { qty: 'x', price: '2.00' }] }}
      />,
    )
    expect(document.querySelector('tbody tr')?.getAttribute('data-row-id')).toMatch(/^row-\d+$/)
    expect(screen.getAllByText('Unknown column "gone"').length).toBeGreaterThan(0)
    expect(document.body.textContent).toContain('$1.25')
    expect(document.body.textContent).toContain('1.88')
    expect(document.body.textContent).toContain('1.25')
    expect(document.body.textContent).toContain('Unknown field "nope"')
    expect(screen.getByText(/Line sum:/).textContent).toContain('1.88')
    expect(screen.getByText(/Note min:/).textContent).toContain('\u2013')
    expect(document.body.textContent).not.toContain('NaN')
    expect(document.body.textContent).not.toContain('Infinity')
  })

  it('keeps every place when the operands carry enough scale', () => {
    render(
      <SchemaForm
        dataSchema={{
          type: 'object',
          additionalProperties: false,
          properties: {
            lines: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  qty: { type: 'string', title: 'Qty', pattern: '^-?(0|[1-9][0-9]*)(\\.[0-9]{1,1})?$', 'x-loomtiq': { type: 'decimal', scale: 1 } },
                  price: { type: 'string', title: 'Price', pattern: '^-?(0|[1-9][0-9]*)(\\.[0-9]{1,3})?$', 'x-loomtiq': { type: 'decimal', scale: 3 } },
                },
              },
            },
          },
        }}
        uiSchema={{
          lines: { 'ui:loomtiq': { grid: { columns: [{ field: 'qty' }, { field: 'price' }], computed: [{ id: 'line', label: 'Line', op: 'multiply', of: ['qty', 'price'] }] } } },
        }}
        value={{ lines: [{ qty: '1.5', price: '1.250' }] }}
      />,
    )
    expect(document.body.textContent).toContain('1.875')
  })

  it('reports a computed currency that has no money column', () => {
    render(
      <SchemaForm
        dataSchema={{
          type: 'object',
          additionalProperties: false,
          properties: {
            lines: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  qty: { type: 'string', title: 'Qty', pattern: '^-?(0|[1-9][0-9]*)(\\.[0-9]{1,2})?$', 'x-loomtiq': { type: 'decimal', scale: 2 } },
                  price: { type: 'string', title: 'Price', pattern: '^-?(0|[1-9][0-9]*)(\\.[0-9]{1,2})?$', 'x-loomtiq': { type: 'money', scale: 2 } },
                },
              },
            },
          },
        }}
        uiSchema={{
          lines: { 'ui:loomtiq': { grid: { columns: [{ field: 'qty' }, { field: 'price' }], computed: [{ id: 'money', label: 'Money', op: 'multiply', of: ['qty', 'price'], display: 'currency' }] } } },
        }}
        value={{ lines: [{ qty: '2.00', price: '3.00' }] }}
      />,
    )
    expect(document.body.textContent).toContain('Missing currency code')
  })

  it('moves between rows and stays put for other keys, ranges, and the last cell', () => {
    render(
      <SchemaForm
        dataSchema={{
          type: 'object',
          properties: { lines: { type: 'array', items: { type: 'object', properties: { sku: { type: 'string', title: 'SKU' }, note: { type: 'string', title: 'Note' } } } } },
        }}
        uiSchema={{ lines: { 'ui:loomtiq': { grid: { columns: [{ field: 'sku' }, { field: 'note' }] } } } }}
        value={{ lines: [{ sku: 'AB', note: 'N' }, { sku: 'CD', note: 'M' }] }}
      />,
    )
    const scroll = document.querySelector('.lmtq-form-lines-scroll')!
    expect(() => fireEvent.keyDown(scroll, { key: 'ArrowRight' })).not.toThrow()
    const skus = screen.getAllByLabelText<HTMLInputElement>('SKU')
    const notes = screen.getAllByLabelText<HTMLInputElement>('Note')
    skus[0]!.focus()
    skus[0]!.setSelectionRange(2, 2)
    expect(fireEvent.keyDown(skus[0]!, { key: 'Enter' })).toBe(false)
    fireEvent.keyDown(skus[0]!, { key: 'a' })
    expect(document.activeElement).toBe(skus[0])
    onGridKey({ key: 'a', target: skus[0], preventDefault() {} } as never, new Map(), () => {})
    expect(document.activeElement).toBe(skus[0])
    skus[0]!.setSelectionRange(1, 1)
    fireEvent.keyDown(skus[0]!, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(skus[0])
    skus[0]!.setSelectionRange(2, 2)
    fireEvent.keyDown(skus[0]!, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(skus[1])
    notes[1]!.focus()
    notes[1]!.setSelectionRange(1, 1)
    fireEvent.keyDown(notes[1]!, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(notes[1])
    fireEvent.keyDown(document.querySelector('.lmtq-form-lines-scroll')!, { key: 'ArrowLeft' })
    expect(document.activeElement).toBe(notes[1])
  })

  it('ignores a non-element key target and keeps the first focused value', () => {
    const prior = new Map<string, unknown>()
    const setPointer = vi.fn()
    expect(() => onGridKey({ key: 'ArrowLeft', target: 'x', preventDefault() {} } as never, prior, setPointer)).not.toThrow()
    expect(setPointer).not.toHaveBeenCalled()
    expect(() => remember({ target: 'x' } as never, prior, {})).not.toThrow()
    render(
      <SchemaForm
        dataSchema={{ type: 'object', properties: { lines: { type: 'array', items: { type: 'object', properties: { sku: { type: 'string', title: 'SKU' } } } } } }}
        uiSchema={{ lines: { 'ui:loomtiq': { grid: { columns: [{ field: 'sku' }] } } } }}
        value={{ lines: [{ sku: 'AB' }] }}
      />,
    )
    const sku = screen.getByLabelText('SKU')
    sku.focus()
    fireEvent.change(sku, { target: { value: 'ABZ' } })
    sku.blur()
    sku.focus()
    fireEvent.keyDown(sku, { key: 'Escape' })
    expect(screen.getByLabelText('SKU')).toHaveValue('AB')
  })
})

describe('display values', () => {
  it('clears a cell width that is no longer set', () => {
    const view = render(<SizedCell width={80}>Qty</SizedCell>)
    expect(document.querySelector('td')?.style.width).toBe('80px')
    view.rerender(<SizedCell>Qty</SizedCell>)
    expect(document.querySelector('td')?.style.width).toBe('')
  })
})

describe('form model', () => {
  it('reuses a cached model and rejects a Data Schema that is not an object', () => {
    const input = { dataSchema: { type: 'object', additionalProperties: false, properties: { title: { type: 'string', title: 'Title' } } }, uiSchema: {}, mode: 'edit' as const, widgets: [], displays: [] }
    expect(getFormModel(input)).toBe(getFormModel(input))
    expect(formModelCacheSize()).toBe(1)
    const broken = getFormModel({ dataSchema: null, uiSchema: {}, mode: 'edit', widgets: [], displays: [] })
    expect(broken).toEqual({ ok: false, messages: ['Data Schema must be an object'] })
    expect(flatFields(broken)).toEqual([])
  })

  it('shows invalid documents, hidden read-only fields, and widget choices', () => {
    expect(getFormModel({
      dataSchema: { type: 'object', properties: { title: { type: 'string' } } },
      uiSchema: { 'ui:loomtiq': { version: 2 } },
      mode: 'edit',
      widgets: [],
      displays: [],
    }).ok).toBe(false)
    const dup = getFormModel({
      dataSchema: { type: 'object', additionalProperties: false, properties: { title: { type: 'string', title: 'Title' } } },
      uiSchema: { 'ui:loomtiq': { version: 1, sections: [{ id: 'a', title: 'A', columns: 1, fields: ['/title'] }, { id: 'b', title: 'B', columns: 1, fields: ['/title'] }] } },
      mode: 'edit',
      widgets: [],
      displays: [],
    })
    expect(dup.ok && dup.fields.filter((field) => field.name === 'title')).toHaveLength(1)
    const missing = getFormModel({
      dataSchema: { type: 'object', additionalProperties: false, properties: { title: { type: 'string', title: 'Title' } } },
      uiSchema: { 'ui:loomtiq': { version: 1, sections: [{ id: 'a', title: 'A', columns: 1, fields: ['/gone', '/title'] }] } },
      mode: 'edit',
      widgets: [],
      displays: [],
    })
    expect(missing.ok && missing.fields.map((field) => field.name)).toEqual(['title'])
    const hidden = getFormModel({
      dataSchema: { type: 'object', additionalProperties: false, required: ['code'], properties: { code: { type: 'string', title: 'Code', readOnly: true }, nested: { type: 'object', properties: { lock: { type: 'string', title: 'Lock', readOnly: true } } } } },
      uiSchema: {},
      mode: 'submit',
      widgets: [],
      displays: [],
    })
    expect(hidden.ok && hidden.messages.join(' ')).toContain('A required read-only field needs a default')
    expect(hidden.ok && hidden.fields.some((field) => field.name === 'code')).toBe(false)
    const nested = hidden.ok ? hidden.fields.find((field) => field.name === 'nested') : undefined
    expect(nested?.children?.some((field) => field.name === 'lock')).toBe(false)
  })

  it('surfaces bad text, labels, rows, input types, visibility, and order', () => {
    render(
      <SchemaForm
        dataSchema={{
          type: 'object',
          additionalProperties: false,
          properties: {
            title: { type: 'string', title: 'Title' },
            body: { type: 'string', title: 'Body' },
            tel: { type: 'string', title: 'Tel' },
            badTel: { type: 'string', title: 'Bad tel' },
            flag: { type: 'boolean', title: 'Flag' },
            status: { type: 'string', title: 'Status', enum: ['open'] },
            tags: { type: 'array', title: 'Tags', items: { type: 'string', enum: ['a'] } },
            at: { type: 'string', title: 'At', format: 'date-time' },
            clock: { type: 'string', title: 'Clock', format: 'time' },
            box: { type: 'object', title: 'Box', properties: { city: { type: 'string', title: 'City' } } },
            note: { type: 'string', title: 'Note' },
            shown: { type: 'string', title: 'Shown' },
            secret: { type: 'string', title: 'Secret' },
          },
        }}
        uiSchema={{
          title: { 'ui:title': 1, 'ui:help': 2, 'ui:placeholder': 3, 'ui:label': 'yes' },
          body: { 'ui:widget': 'textarea', 'ui:rows': 4 },
          tel: { 'ui:inputType': 'tel' },
          badTel: { 'ui:inputType': 'nope' },
          note: { 'ui:loomtiq': { visibleWhen: { pointer: '/shown', op: 'in', value: 'open' } } },
        }}
        value={{ title: 'T', body: 'B', flag: true, status: 'open', tags: ['a'], at: '2026-10-29T10:30:00Z', clock: '10:30' }}
      />,
    )
    expect(document.body.textContent).toContain('Title must be text')
    expect(document.body.textContent).toContain('Help must be text')
    expect(document.body.textContent).toContain('Placeholder must be text')
    expect(screen.getByText('ui:label must be true or false')).toBeTruthy()
    expect(screen.getByLabelText('Body')).toHaveAttribute('rows', '4')
    expect(screen.getByLabelText('Tel')).toHaveAttribute('type', 'tel')
    expect(screen.getByText('Input type "nope" is not supported')).toBeTruthy()
    expect(screen.getByText('Visibility rule is invalid')).toBeTruthy()
    const ordered = getFormModel({
      dataSchema: { type: 'object', additionalProperties: false, properties: { a: { type: 'string', title: 'Alpha' }, b: { type: 'string', title: 'Beta' } } },
      uiSchema: { 'ui:order': ['b'] },
      mode: 'edit',
      widgets: [],
      displays: [],
    })
    expect(ordered.ok && ordered.fields.map((field) => field.name)).toEqual(['b'])
    expect(screen.getAllByRole('checkbox').length).toBeGreaterThan(0)
    expect(screen.getByRole('combobox')).toBeTruthy()
    expect(screen.getByLabelText('At').closest('.ant-picker')).toBeTruthy()
    expect(screen.getByLabelText('Clock').closest('.ant-picker')).toBeTruthy()
  })

  it('uses the default display for lists and reports an unknown widget on the control', () => {
    const model = getFormModel({
      dataSchema: { type: 'object', additionalProperties: false, properties: { tags: { type: 'array', items: { type: 'string', enum: ['a'] } }, rows: { type: 'array', items: { type: 'string' } } } },
      uiSchema: {},
      mode: 'edit',
      widgets: [],
      displays: [],
    })
    expect(model.ok && model.fields.find((field) => field.name === 'tags')?.widget).toBe('checkboxes')
    expect(model.ok && model.fields.find((field) => field.name === 'tags')?.display).toBe('tags')
    expect(model.ok && model.fields.find((field) => field.name === 'rows')?.display).toBe('count')
    expect(model.ok && model.fields.find((field) => field.name === 'rows')?.widget).toBe('array')
    const box = getFormModel({
      dataSchema: { type: 'object', additionalProperties: false, properties: { box: { type: 'object', properties: { city: { type: 'string' } } } } },
      uiSchema: {},
      mode: 'edit',
      widgets: [],
      displays: [],
    })
    expect(box.ok && box.fields[0]?.widget).toBe('object')
    render(
      <SchemaForm
        dataSchema={{ type: 'object', additionalProperties: false, properties: { ok: { type: 'boolean', title: 'Ok' }, name: { type: 'string', title: 'Name', readOnly: true } } }}
        uiSchema={{ ok: { 'ui:widget': 'supplierPicker' }, name: { 'ui:loomtiq': { display: 'made-up' } } }}
        widgets={{}}
        displayTypes={{ badge: () => <p>HOST-BADGE</p> }}
        value={{ ok: true, name: 'Alpha' }}
      />,
    )
    expect(screen.getByRole('checkbox')).toBeTruthy()
    expect(screen.getAllByText('Widget "supplierPicker" is not available').length).toBeGreaterThan(1)
  })

  it('uses a host display and keeps the value when the display name is unknown', () => {
    function Badge() {
      return <p>HOST-BADGE</p>
    }
    render(
      <SchemaForm
        dataSchema={{ type: 'object', additionalProperties: false, properties: { name: { type: 'string', title: 'Name', readOnly: true }, nick: { type: 'string', title: 'Nick', readOnly: true } } }}
        uiSchema={{ name: { 'ui:loomtiq': { display: 'badge' } }, nick: { 'ui:loomtiq': { display: 'made-up' } } }}
        displayTypes={{ badge: Badge }}
        value={{ name: 'Alpha', nick: 'A' }}
      />,
    )
    expect(document.body.textContent).toContain('HOST-BADGE')
    expect(screen.getByText('A')).toBeTruthy()
    expect(screen.getAllByText(/not available/).length).toBeGreaterThan(0)
  })

  it('rejects a bad field extension and a bad rows value', () => {
    render(
      <SchemaForm
        dataSchema={{ type: 'object', additionalProperties: false, properties: { title: { type: 'string', title: 'Title', 'x-loomtiq': { nope: true } }, body: { type: 'string', title: 'Body' } } }}
        uiSchema={{ title: { 'ui:loomtiq': { widget: 1 } }, body: { 'ui:widget': 'textarea', 'ui:rows': 0 }, 'ui:order': ['body', '*'] }}
        value={{ title: 'T', body: 'B' }}
      />,
    )
    expect(document.body.textContent).toMatch(/ui:loomtiq|x-loomtiq|Invalid/i)
    expect(screen.getByText('Rows must be a whole number from 1 to 40')).toBeTruthy()
    expect(document.body.textContent).toContain('Title')
  })

  it('saves a draft only when the record is within the size limit and blocks Next on a section error', async () => {
    const onSaveDraft = vi.fn()
    const view = render(
      <SchemaForm
        dataSchema={{ type: 'object', additionalProperties: false, required: ['title'], properties: { title: { type: 'string', title: 'Title', minLength: 2 } } }}
        uiSchema={{}}
        value={{ title: 'Hi' }}
        onSaveDraft={onSaveDraft}
      />,
    )
    fireEvent.change(screen.getByLabelText(/^Title/), { target: { value: 'x'.repeat(3_000_000) } })
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }))
    expect(onSaveDraft).not.toHaveBeenCalled()
    expect(screen.getByText(/too large/i)).toBeTruthy()
    view.unmount()
    render(
      <SchemaForm
        dataSchema={{ type: 'object', additionalProperties: false, properties: { a: { type: 'string', title: 'Alpha', minLength: 2 }, b: { type: 'string', title: 'Beta' } } }}
        uiSchema={{ 'ui:loomtiq': { version: 1, steps: true, sections: [{ id: 's1', title: 'First', columns: 1, fields: ['/a'] }, { id: 's2', title: 'Second', columns: 1, fields: ['/b'] }] } }}
        mode="submit"
        value={{ a: 'Z', b: 'two' }}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    await vi.waitFor(() => expect(document.body.textContent).toContain('at least 2'))
    expect(screen.queryByLabelText('Beta')).toBeNull()
  })
})

describe('display branches that must change the text', () => {
  it('hides the value when the display does not apply', () => {
    render(
      <SchemaForm
        dataSchema={{ type: 'object', additionalProperties: false, properties: { n: { type: 'number', title: 'N', readOnly: true } } }}
        uiSchema={{ n: { 'ui:loomtiq': { display: 'date' } } }}
        value={{ n: 424242 }}
      />,
    )
    expect(document.body.textContent).not.toContain('424242')
    expect(document.body.textContent).toMatch(/date/i)
  })

  it('does not render tag chips for a blank value', () => {
    render(
      <SchemaForm
        dataSchema={{ type: 'object', additionalProperties: false, properties: { chip: { type: 'string', title: 'Chip', readOnly: true } } }}
        uiSchema={{ chip: { 'ui:loomtiq': { display: 'tag' } } }}
        value={{ chip: '   ' }}
      />,
    )
    expect(document.querySelector('.lmtq-form-tags')).toBeNull()
  })

  it('formats date-only values in UTC and keeps an offset string for iso', () => {
    const script = `
      const { formatDateValue } = await import('${dateFormatUrl}')
      const medium = formatDateValue('2026-10-28', 'medium')
      const dmy = formatDateValue('2026-10-28', 'dmy')
      const iso = formatDateValue('2026-10-28T15:00:00.000Z', 'iso')
      const localDmy = formatDateValue('2026-10-28T15:00:00.000Z', 'dmy')
      if (medium !== '28 Oct 2026') throw new Error('medium ' + medium)
      if (dmy !== '28/10/2026') throw new Error('dmy ' + dmy)
      if (iso !== '2026-10-28T15:00:00.000Z') throw new Error('iso ' + iso)
      if (!/^\\d{2}\\/\\d{2}\\/\\d{4}$/.test(localDmy)) throw new Error('local ' + localDmy)
    `
    execFileSync(process.execPath, ['--experimental-strip-types', '-e', script], {
      cwd: process.cwd(),
      env: { ...process.env, TZ: 'America/New_York' },
      encoding: 'utf8',
    })
  })
})
