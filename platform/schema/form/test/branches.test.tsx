// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SchemaCompileError } from '@loomtiq/schema-core'
import { measureRecord } from '../src/assess.js'
import { browserErrors } from '../src/browser-errors.js'
import { localDateTimeToOffset, offsetDateTimeToLocal } from '../src/datetime.js'
import { omitOptionalReadOnly, problemList, schemaDefaults } from '../src/defaults.js'
import { currencyOf, rowErrorCount } from '../src/format.js'
import { SchemaForm } from '../src/index.js'
import { clearFormModelCache, formModelCacheSize, getFormModel } from '../src/model.js'
import { unsafeErrors } from '../src/unsafe.js'

afterEach(() => {
  cleanup()
  clearFormModelCache()
})

describe('branch behaviour', () => {
  it('rejects a record JSON.stringify cannot turn into text', () => {
    expect(measureRecord(undefined).ok).toBe(false)
    expect(measureRecord(() => undefined).ok).toBe(false)
  })

  it('stops a circular record before the edit walk', async () => {
    const record: { self?: unknown } = {}
    record.self = record
    const errors = await browserErrors({ dataSchema: { type: 'object' }, uiSchema: {}, record, mode: 'edit' })
    expect(errors[0]?.message).toMatch(/not serialisable/)
  })

  it('submit mode still reports schema errors when a read-only value is also wrong', async () => {
    const dataSchema = {
      type: 'object',
      additionalProperties: false,
      properties: {
        title: { type: 'string', minLength: 2 },
        code: { type: 'string', readOnly: true, default: 'A' },
      },
    }
    const record = { title: 'OK', code: 'B' }
    const errors = await browserErrors({ dataSchema, uiSchema: {}, record, before: record, mode: 'submit' })
    expect(errors.some((error) => error.pointer === '/code' && error.keyword === 'readOnly')).toBe(true)
  })

  it('turns a schema the compiler rejects into field errors', async () => {
    const errors = await browserErrors({
      dataSchema: { type: 'object', properties: { a: { $ref: 'https://example.com/remote' } } },
      uiSchema: {},
      record: {},
      mode: 'edit',
    })
    expect(errors[0]?.keyword).toBe('schema')
    expect(errors[0]?.message.length).toBeGreaterThan(0)
    expect(errors).not.toBeInstanceOf(SchemaCompileError)
  })

  it('leaves a datetime-local string alone when it is not a real local value', () => {
    expect(localDateTimeToOffset('nope')).toBe('nope')
    expect(localDateTimeToOffset('2026-99-99T99:99')).toBe('2026-99-99T99:99')
    expect(offsetDateTimeToLocal('not-a-date')).toBe('not-a-date')
    expect(offsetDateTimeToLocal('2026-10-29T10:30:45')).toBe('2026-10-29T10:30')
  })

  it('builds defaults for nested objects and minItems, and ignores a non-object draft', () => {
    const defaults = schemaDefaults({
      type: 'object',
      properties: {
        title: { type: 'string', default: 'PO' },
        lines: { type: 'array', minItems: 1, items: { type: 'object', properties: { sku: { const: 'S' } } } },
      },
    })
    expect(defaults).toMatchObject({ title: 'PO', lines: [{ sku: 'S' }] })
    expect(schemaDefaults('nope')).toBeUndefined()
    let nested: Record<string, unknown> = { type: 'string', default: 'deep' }
    for (let index = 0; index < 9; index += 1) nested = { type: 'object', properties: { child: nested } }
    expect(schemaDefaults(nested)).toBeUndefined()
    expect(schemaDefaults({ type: 'object', properties: { gone: undefined } })).toBeUndefined()
  })

  it('keeps an optional read-only value that is not the default and accepts a non-object record', () => {
    const dataSchema = {
      type: 'object',
      properties: {
        note: { type: 'string', readOnly: true, default: 'keep' },
        free: { type: 'string', readOnly: true },
      },
    }
    expect(omitOptionalReadOnly(dataSchema, { note: 'changed', free: 'stay' })).toMatchObject({ note: 'changed', free: 'stay' })
    expect(omitOptionalReadOnly(dataSchema, { note: 'keep', free: 'stay' })).toEqual({ free: 'stay' })
    expect(omitOptionalReadOnly(dataSchema, 'raw')).toBe('raw')
  })

  it('reads a server problem list from an array or an errors object', () => {
    const item = { pointer: '/title', keyword: 'minLength', message: 'Too short', params: {} }
    expect(problemList([item])).toEqual([item])
    expect(problemList({ errors: [item] })).toEqual([item])
    expect(problemList(new Error('nope'))).toBeUndefined()
  })

  it('shows a server problem list thrown by onSubmit', async () => {
    const onSubmit = vi.fn(async () => {
      throw [{ pointer: '/title', keyword: 'server', message: 'Supplier is closed', params: {} }]
    })
    render(
      <SchemaForm
        dataSchema={{ type: 'object', additionalProperties: false, properties: { title: { type: 'string', title: 'Title' } } }}
        uiSchema={{}}
        mode="submit"
        value={{ title: 'Hello' }}
        onSubmit={onSubmit}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }))
    await vi.waitFor(() => expect(screen.getAllByText('Supplier is closed').length).toBeGreaterThan(0))
  })

  it('shows a currency, tag, count, and lookup display', () => {
    render(
      <SchemaForm
        dataSchema={{
          type: 'object',
          additionalProperties: false,
          properties: {
            title: { type: 'string', title: 'Title' },
            state: { type: 'string', readOnly: true, default: 'open', enum: ['open'] },
            badge: { type: 'string', readOnly: true, default: 'rush' },
            conf: { type: 'number', readOnly: true, default: 0.5, minimum: 0, maximum: 1 },
            badConf: { type: 'number', readOnly: true, default: 2, minimum: 0, maximum: 1 },
            amount: { type: 'string', readOnly: true, default: '12.50', pattern: '^-?(0|[1-9][0-9]*)(\\.[0-9]{1,2})?$', 'x-loomtiq': { type: 'money', scale: 2 } },
            bare: { type: 'string', readOnly: true, default: '4.00', pattern: '^-?(0|[1-9][0-9]*)(\\.[0-9]{1,2})?$', 'x-loomtiq': { type: 'money', scale: 2 } },
            broken: { type: 'string', readOnly: true, default: '1.00', pattern: '^-?(0|[1-9][0-9]*)(\\.[0-9]{1,2})?$', 'x-loomtiq': { type: 'money', scale: 2 } },
            qty: { type: 'string', readOnly: true, default: '1.50', pattern: '^-?(0|[1-9][0-9]*)(\\.[0-9]{1,2})?$', 'x-loomtiq': { type: 'decimal', scale: 2 } },
            howMany: { type: 'array', readOnly: true, default: ['a', 'b', 'c', 'd', 'e', 'f', 'g'], items: { type: 'string' } },
            site: { type: 'string', readOnly: true, default: 'javascript:alert(1)' },
            page: { type: 'string', readOnly: true, default: 'https://example.com/a' },
            when: { type: 'string', readOnly: true, default: '2026-10-28', format: 'date' },
            blank: { type: 'string', readOnly: true, default: '' },
            look: { type: 'string', readOnly: true, default: 'x', 'x-loomtiq': { lookup: { source: 'suppliers', valueColumn: 'id' } } },
          },
        }}
        uiSchema={{
          state: { 'ui:loomtiq': { display: 'tag', tagRules: [{ match: 'open', tone: 'green', label: 'Open' }] } },
          badge: { 'ui:loomtiq': { display: 'badge', tagFallback: 'auto' } },
          conf: { 'ui:loomtiq': { display: 'confidence', thresholds: { low: 0.4, mid: 0.7 } } },
          badConf: { 'ui:loomtiq': { display: 'confidence' } },
          amount: { 'ui:loomtiq': { display: 'currency', currency: 'USD' } },
          bare: { 'ui:loomtiq': { display: 'currency' } },
          broken: { 'ui:loomtiq': { display: 'currency', currency: 'USD' } },
          qty: { 'ui:loomtiq': { display: 'number' } },
          howMany: { 'ui:loomtiq': { display: 'count' } },
          site: { 'ui:loomtiq': { display: 'link' } },
          page: { 'ui:loomtiq': { display: 'link' } },
          when: { 'ui:loomtiq': { display: 'date', dateStyle: 'dmy' } },
          look: { 'ui:loomtiq': { display: 'lookup' } },
        }}
        mode="submit"
        value={{
          title: 'Hello',
          state: 'open',
          badge: 'rush',
          conf: 0.5,
          badConf: 2,
          amount: '12.50',
          bare: '4.00',
          broken: 'nope',
          qty: '1.50',
          howMany: ['a', 'b', 'c', 'd', 'e', 'f', 'g'],
          site: 'javascript:alert(1)',
          page: 'https://example.com/a',
          when: '2026-10-28',
          blank: '',
          look: 'x',
        }}
      />,
    )
    expect(screen.getByText('Open').className).toContain('lmtq-form-tag')
    expect(document.querySelector('.lmtq-form-badge')).toBeTruthy()
    expect(document.body.textContent).toContain('50%')
    expect(screen.getByText('out of range')).toBeTruthy()
    expect(screen.getByText('$12.50')).toBeTruthy()
    expect(screen.getByText('Missing currency code')).toBeTruthy()
    expect(screen.getByText('Amount is not a decimal string')).toBeTruthy()
    expect(screen.getByText('1.50')).toBeTruthy()
    expect(screen.getByText('7')).toBeTruthy()
    expect(screen.getByText('28/10/2026')).toBeTruthy()
    expect(screen.getByText('Lookup not configured')).toBeTruthy()
    expect(screen.getByText('\u2013')).toBeTruthy()
    const link = screen.getByRole('link', { name: 'https://example.com/a' })
    expect(link.getAttribute('href')).toBe('https://example.com/a')
    expect(screen.queryByRole('link', { name: 'javascript:alert(1)' })).toBeNull()
  })

  it('hides a hidden widget and rejects a visibility rule that points at a row', () => {
    render(
      <SchemaForm
        dataSchema={{
          type: 'object',
          properties: {
            secret: { type: 'string', title: 'Secret', default: 'x' },
            note: { type: 'string', title: 'Note' },
          },
        }}
        uiSchema={{
          secret: { 'ui:widget': 'hidden' },
          note: { 'ui:loomtiq': { visibleWhen: { pointer: '/lines/0/sku', op: 'eq', value: 'A' } } },
        }}
        value={{ secret: 'x', note: 'n' }}
      />,
    )
    expect(screen.queryByLabelText('Secret')).toBeNull()
    expect(screen.getByText('Visibility rule is invalid')).toBeTruthy()
  })

  it('stores an empty value and an integer step, and names an unsafe key inside an array', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    render(
      <SchemaForm
        dataSchema={{
          type: 'object',
          properties: {
            title: { type: 'string', title: 'Title' },
            qty: { type: 'integer', title: 'Qty' },
            cost: { type: 'number', title: 'Cost', multipleOf: 0.01 },
          },
        }}
        uiSchema={{ title: { 'ui:emptyValue': 'blank' }, cost: { 'ui:widget': 'updown' } }}
        mode="submit"
        value={{ title: 'Hello', qty: 2, cost: 1 }}
        onSubmit={onSubmit}
      />,
    )
    expect(screen.getByLabelText('Qty')).toHaveAttribute('step', '1')
    expect(screen.getByLabelText('Cost')).toHaveAttribute('step', '0.01')
    await user.clear(screen.getByLabelText('Title'))
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }))
    await vi.waitFor(() => expect(onSubmit).toHaveBeenCalled())
    expect(onSubmit.mock.calls[0]?.[0]).toMatchObject({ title: 'blank' })
    const row = Object.create(null) as Record<string, unknown>
    Object.defineProperty(row, '__proto__', { value: { polluted: true }, enumerable: true })
    const nested = unsafeErrors({ rows: [row] })
    expect(nested.some((error) => error.params.key === '__proto__')).toBe(true)
  })

  it('does not add a row when the line is already at maxItems', () => {
    const data = {
      type: 'object',
      properties: {
        lines: {
          type: 'array',
          maxItems: 1,
          items: { type: 'object', properties: { sku: { type: 'string', title: 'SKU' } } },
        },
      },
    }
    const ui = { lines: { 'ui:loomtiq': { grid: { columns: [{ field: 'sku' }], totals: [{ column: 'sku', op: 'count', label: 'Rows' }, { column: 'qty', op: 'min', label: 'Min' }, { column: 'qty', op: 'max', label: 'Max' }] } } } }
    render(
      <SchemaForm
        dataSchema={{
          ...data,
          properties: {
            lines: {
              ...data.properties.lines,
              items: { type: 'object', properties: { sku: { type: 'string', title: 'SKU' }, qty: { type: 'number', title: 'Qty' } } },
            },
          },
        }}
        uiSchema={ui}
        value={{ lines: [{ sku: 'A', qty: 2 }, { sku: 'B', qty: 5 }] }}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Add row' }))
    expect(screen.getAllByLabelText('SKU')).toHaveLength(2)
    expect(screen.getByText(/Rows:/).textContent).toContain('2')
    expect(screen.getByText(/Min:/).textContent).toContain('2')
    expect(screen.getByText(/Max:/).textContent).toContain('5')
  })

  it('moves right only at the end of the cell', () => {
    const data = {
      type: 'object',
      properties: {
        lines: { type: 'array', items: { type: 'object', properties: { sku: { type: 'string', title: 'SKU' }, note: { type: 'string', title: 'Note' } } } },
      },
    }
    const ui = { lines: { 'ui:loomtiq': { grid: { columns: [{ field: 'sku' }, { field: 'note' }] } } } }
    render(<SchemaForm dataSchema={data} uiSchema={ui} value={{ lines: [{ sku: 'AB', note: 'N' }] }} />)
    const sku = screen.getByLabelText<HTMLInputElement>('SKU')
    sku.focus()
    sku.setSelectionRange(0, 2)
    fireEvent.keyDown(sku, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(sku)
    sku.setSelectionRange(2, 2)
    fireEvent.keyDown(sku, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(screen.getByLabelText('Note'))
  })

  it('classifies currency and row errors', () => {
    expect(currencyOf('').ok).toBe(false)
    expect(currencyOf('usd').ok).toBe(false)
    expect(currencyOf('USD')).toEqual({ ok: true, code: 'USD' })
    expect(rowErrorCount([{ pointer: '/lines/1/sku', keyword: 'minLength', message: 'x', params: {} }, { pointer: '/other', keyword: 'x', message: 'y', params: {} }], '/lines')).toBe(1)
  })

  it('drops the oldest form model once the cache is full', () => {
    clearFormModelCache()
    for (let index = 0; index < 55; index += 1) {
      getFormModel({
        dataSchema: { type: 'object', properties: { [`f${index}`]: { type: 'string' } } },
        uiSchema: {},
        mode: 'edit',
        widgets: [],
        displays: [],
      })
    }
    expect(formModelCacheSize()).toBeLessThanOrEqual(50)
  })

  it('shows the unknown-widget notice on an enum field as well as the form warning', () => {
    render(
      <SchemaForm
        dataSchema={{ type: 'object', properties: { status: { type: 'string', title: 'Status', enum: ['open', 'closed'] } } }}
        uiSchema={{ status: { 'ui:widget': 'supplierPicker' } }}
        value={{ status: 'open' }}
      />,
    )
    expect(screen.getAllByText('Widget "supplierPicker" is not available').length).toBeGreaterThan(1)
  })
})
