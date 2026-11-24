// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SchemaForm } from '../src/index.js'
import { omitOptionalReadOnly, schemaDefaults } from '../src/defaults.js'
import { formatNumber, rowErrorLabel } from '../src/format.js'
import { clearFormModelCache } from '../src/model.js'
import { isVisible } from '../src/values.js'

afterEach(() => {
  cleanup()
  clearFormModelCache()
  vi.useRealTimers()
})

const kitchen = {
  type: 'object',
  additionalProperties: false,
  properties: {
    name: { type: 'string', title: 'Name', description: 'Given name' },
    bio: { type: 'string', title: 'Bio' },
    secret: { type: 'string', title: 'Secret' },
    email: { type: 'string', title: 'Email', format: 'email' },
    site: { type: 'string', title: 'Website', format: 'uri' },
    when: { type: 'string', title: 'When', format: 'date' },
    qty: { type: 'integer', title: 'Qty', minimum: 0, maximum: 9 },
    score: { type: 'number', title: 'Score', minimum: 0, maximum: 1 },
    ok: { type: 'boolean', title: 'Ok' },
    on: { type: 'boolean', title: 'On' },
    choice: { type: 'string', title: 'Choice', enum: ['a', 'b'] },
    tags: { type: 'array', title: 'Tags', uniqueItems: true, items: { type: 'string', enum: ['red', 'blue'] } },
    amount: { type: 'string', title: 'Amount', pattern: '^-?(0|[1-9][0-9]*)(\\.[0-9]{1,2})?$', 'x-loomtiq': { type: 'money', currency: 'USD', scale: 2 } },
    note: { type: 'string', title: 'Note', readOnly: true, default: 'locked' },
    city: { type: 'string', title: 'City' },
    gap: { type: 'number', title: 'Gap' },
  },
}

const kitchenUi = {
  'ui:loomtiq': {
    version: 1,
    sections: [
      {
        id: 'main',
        title: 'Main',
        columns: 2,
        fields: ['/name', '/bio', '/secret', '/email', '/site', '/when', '/qty', '/score', '/ok', '/on', '/choice', '/tags', '/amount', '/note', '/city', '/gap'],
      },
    ],
  },
  name: { 'ui:help': 'Your name', 'ui:enableMarkdownInHelp': true },
  bio: { 'ui:widget': 'textarea', 'ui:options': { rows: 3 } },
  secret: { 'ui:widget': 'password' },
  qty: { 'ui:widget': 'updown' },
  score: { 'ui:widget': 'range' },
  ok: { 'ui:widget': 'checkbox' },
  on: { 'ui:loomtiq': { widget: 'switch' } },
  choice: { 'ui:widget': 'radio', 'ui:enumNames': ['Alpha', 'Beta'] },
  tags: { 'ui:widget': 'checkboxes' },
  amount: { 'ui:loomtiq': { widget: 'money' } },
  note: { 'ui:loomtiq': { display: 'text' } },
  city: { 'ui:widget': 'supplierPicker' },
  gap: { 'ui:widget': 'range' },
}

describe('widgets and states', () => {
  it('renders the built-in widgets, an unknown widget marker, and a range error', () => {
    render(<SchemaForm dataSchema={kitchen} uiSchema={kitchenUi} mode="edit" value={{ name: 'Alpha', note: 'locked', choice: 'a', ok: true }} />)
    expect(screen.getByLabelText('Name')).toBeTruthy()
    expect(screen.getByLabelText('Bio').tagName).toBe('TEXTAREA')
    expect(screen.getByLabelText('Secret')).toHaveAttribute('type', 'password')
    expect(screen.getByLabelText('Email')).toHaveAttribute('type', 'email')
    expect(screen.getByLabelText('Website')).toHaveAttribute('type', 'url')
    expect(document.querySelector('.ant-picker')).toBeTruthy()
    expect(screen.getByLabelText('Qty').closest('.ant-input-number, .ant-input')).toBeTruthy()
    expect(screen.getByLabelText('Score')).toHaveAttribute('type', 'range')
    expect(screen.getByLabelText('Ok')).toHaveAttribute('type', 'checkbox')
    expect(screen.getByRole('switch', { name: 'On' })).toBeTruthy()
    expect(screen.getByRole('radio', { name: 'Alpha' })).toBeTruthy()
    expect(screen.getByRole('checkbox', { name: 'red' })).toBeTruthy()
    expect(screen.getByText('USD')).toBeTruthy()
    expect(screen.getByText('locked')).toBeTruthy()
    expect(screen.getAllByText('Widget "supplierPicker" is not available').length).toBeGreaterThan(0)
    expect(screen.getByText('Range needs a minimum and a maximum')).toBeTruthy()
    expect(screen.getAllByText('Markdown is shown as plain text').length).toBeGreaterThan(0)
    expect(screen.getByText('Your name')).toBeTruthy()
  })

  it('hides a field whose visibility rule does not match and keeps its value', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    const data = {
      type: 'object',
      properties: {
        method: { type: 'string', title: 'Method', enum: ['pickup', 'courier'] },
        address: { type: 'string', title: 'Address' },
      },
    }
    const ui = {
      method: { 'ui:widget': 'select' },
      address: { 'ui:loomtiq': { visibleWhen: { pointer: '/method', op: 'eq', value: 'courier' } } },
    }
    render(<SchemaForm dataSchema={data} uiSchema={ui} mode="edit" value={{ method: 'pickup', address: 'Dock' }} onSubmit={onSubmit} />)
    expect(screen.queryByLabelText('Address')).toBeNull()
    await user.click(screen.getByRole('combobox', { name: 'Method' }))
    await user.click(await screen.findByTitle('courier'))
    expect(screen.getByLabelText('Address')).toHaveValue('Dock')
  })

  it('stops at max items and can undo a removed row', async () => {
    const user = userEvent.setup()
    const data = {
      type: 'object',
      properties: {
        lines: {
          type: 'array',
          title: 'Lines',
          minItems: 1,
          maxItems: 2,
          items: { type: 'object', properties: { sku: { type: 'string', title: 'SKU' } } },
        },
      },
    }
    const ui = {
      lines: {
        'ui:options': { orderable: true },
        'ui:loomtiq': { grid: { columns: [{ field: 'sku', width: 80 }] } },
      },
    }
    render(<SchemaForm dataSchema={data} uiSchema={ui} value={{ lines: [{ sku: 'A' }, { sku: 'B' }] }} />)
    expect(screen.getByRole('button', { name: 'Add row' })).toBeDisabled()
    await user.click(screen.getAllByRole('button', { name: 'Remove' })[1]!)
    expect(screen.getAllByLabelText('SKU')).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: 'Undo remove' }))
    expect(screen.getAllByLabelText('SKU')).toHaveLength(2)
    await user.click(screen.getAllByRole('button', { name: 'Move down' })[0]!)
    expect(screen.getAllByLabelText('SKU')[0]).toHaveValue('B')
  })

  it('shows one section at a time when steps are enabled', async () => {
    const user = userEvent.setup()
    const data = {
      type: 'object',
      properties: {
        a: { type: 'string', title: 'Alpha' },
        b: { type: 'string', title: 'Beta' },
      },
    }
    const ui = {
      'ui:loomtiq': {
        version: 1,
        steps: true,
        sections: [
          { id: 's1', title: 'First', columns: 1, fields: ['/a'] },
          { id: 's2', title: 'Second', columns: 1, fields: ['/b'] },
        ],
      },
    }
    render(<SchemaForm dataSchema={data} uiSchema={ui} mode="submit" value={{ a: 'one', b: 'two' }} />)
    expect(screen.getByLabelText('Alpha')).toBeTruthy()
    expect(screen.queryByLabelText('Beta')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Next' }))
    expect(screen.getByLabelText('Beta')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Back' }))
    expect(screen.getByLabelText('Alpha')).toHaveValue('one')
  })

  it('refuses a short autosave interval', async () => {
    vi.useFakeTimers()
    const onSaveDraft = vi.fn()
    render(
      <SchemaForm
        dataSchema={{ type: 'object', properties: { title: { type: 'string', title: 'Title' } } }}
        uiSchema={{}}
        mode="submit"
        value={{ title: 'Hello' }}
        autosaveMs={1000}
        onSaveDraft={onSaveDraft}
      />,
    )
    expect(screen.getByText('Autosave interval must be at least 5000 ms')).toBeTruthy()
    await vi.advanceTimersByTimeAsync(2000)
    expect(onSaveDraft).not.toHaveBeenCalled()
  })

  it('shows a generic retry message when submit fails for another reason', async () => {
    const onSubmit = vi.fn(async () => {
      throw new Error('secret database')
    })
    render(
      <SchemaForm
        dataSchema={{ type: 'object', properties: { title: { type: 'string', title: 'Title' } } }}
        uiSchema={{}}
        mode="submit"
        value={{ title: 'Hello' }}
        onSubmit={onSubmit}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }))
    await vi.waitFor(() => expect(screen.getByText('Something went wrong. Try again.')).toBeTruthy())
    expect(document.body.textContent).not.toContain('secret database')
  })

  it('ignores an initial value for a read-only field and reports it', () => {
    render(
      <SchemaForm
        dataSchema={{
          type: 'object',
          properties: {
            id: { type: 'string', title: 'Id', readOnly: true, default: 'gen' },
            title: { type: 'string', title: 'Title' },
          },
        }}
        uiSchema={{}}
        mode="submit"
        initialValues={{ id: 'nope', title: 'Hello', extra: 1 }}
      />,
    )
    expect(screen.getByText('Initial value for read-only field Id was ignored')).toBeTruthy()
    expect(screen.getByText('Could not place extra')).toBeTruthy()
    expect(screen.getByText('gen')).toBeTruthy()
  })

  it('shows an error panel for a tier C document', () => {
    render(<SchemaForm dataSchema={{ oneOf: [{ type: 'string' }, { type: 'number' }] }} uiSchema={{}} />)
    expect(screen.getByRole('alert').textContent).toContain("can't be shown")
    expect(screen.queryByRole('textbox')).toBeNull()
  })
})

describe('pure helpers', () => {
  it('evaluates visibility and default records', () => {
    expect(isVisible({ pointer: '/method', op: 'eq', value: 'courier' }, { method: 'courier' }, false)).toBe(true)
    expect(isVisible({ pointer: '/method', op: 'ne', value: 'courier' }, { method: 'pickup' }, false)).toBe(true)
    expect(isVisible({ pointer: '/method', op: 'filled' }, { method: 'pickup' }, false)).toBe(true)
    expect(isVisible({ pointer: '/method', op: 'empty' }, {}, false)).toBe(true)
    expect(isVisible({ pointer: '/method', op: 'in', value: ['courier'] }, { method: 'courier' }, false)).toBe(true)
    expect(isVisible({ all: [{ pointer: '/method', op: 'eq', value: 'courier' }] }, { method: 'courier' }, false)).toBe(true)
    expect(isVisible({ any: [{ pointer: '/method', op: 'eq', value: 'courier' }] }, { method: 'pickup' }, false)).toBe(false)
    expect(isVisible({ pointer: '/method', op: 'eq', value: 'courier' }, { method: 'pickup' }, true)).toBe(true)
    const defaults = schemaDefaults({
      type: 'object',
      properties: { title: { type: 'string', default: 'Hello' }, qty: { const: 2 } },
    }) as { title: string; qty: number }
    expect(defaults.title).toBe('Hello')
    expect(defaults.qty).toBe(2)
    const omitted = omitOptionalReadOnly(
      { type: 'object', properties: { note: { type: 'string', readOnly: true, default: 'x' }, title: { type: 'string' } } },
      { note: 'x', title: 'Hi' },
    ) as { note?: string; title: string }
    expect(omitted.note).toBeUndefined()
    expect(omitted.title).toBe('Hi')
    const kept = omitOptionalReadOnly(
      { type: 'object', properties: { note: { type: 'string', readOnly: true, default: 'x' }, title: { type: 'string', default: 'Hi' } } },
      { note: 'x', title: 'Hi' },
    ) as { note?: string; title?: string }
    expect(kept.title).toBe('Hi')
    expect(kept.note).toBeUndefined()
    expect(rowErrorLabel(1)).toBe('1 row has errors')
    expect(rowErrorLabel(2)).toBe('2 rows have errors')
    expect(formatNumber('en-US', 2, 1)).toBe('1.00')
  })

describe('span and virtual rows', () => {
  it('clamps a field span to the section columns', () => {
    const data = { type: 'object', properties: { a: { type: 'string', title: 'Alpha' } } }
    const ui = {
      'ui:loomtiq': { version: 1, sections: [{ id: 's', title: 'Section', columns: 2, fields: ['/a'] }] },
      a: { 'ui:loomtiq': { span: 3 } },
    }
    render(<SchemaForm dataSchema={data} uiSchema={ui} value={{ a: 'one' }} />)
    const field = document.querySelector('[data-pointer="/a"]')
    expect(field?.className).toContain('lmtq-form-span-2')
    expect(field?.className.includes('lmtq-form-span-3')).toBe(false)
  })

  it('virtualises line items above 100 rows', () => {
    const height = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight')
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
      configurable: true,
      get() {
        return (this as HTMLElement).classList?.contains('lmtq-form-lines-virtual') ? 240 : 48
      },
    })
    const lines = Array.from({ length: 101 }, (_, index) => ({ sku: `S${index}` }))
    const data = {
      type: 'object',
      properties: {
        lines: { type: 'array', title: 'Lines', items: { type: 'object', properties: { sku: { type: 'string', title: 'SKU' } } } },
      },
    }
    const ui = { lines: { 'ui:loomtiq': { grid: { columns: [{ field: 'sku' }] } } } }
    render(<SchemaForm dataSchema={data} uiSchema={ui} value={{ lines }} />)
    const shown = screen.getAllByLabelText('SKU').length
    expect(shown).toBeGreaterThan(0)
    expect(shown).toBeLessThan(101)
    if (height) Object.defineProperty(HTMLElement.prototype, 'clientHeight', height)
  })
})
})

describe('alt widget marker', () => {
  const schema = { type: 'object', properties: { when: { type: 'string', format: 'date', title: 'When' } } }

  function renderAlt(widget: 'alt-date' | 'alt-datetime') {
    render(<SchemaForm dataSchema={schema} uiSchema={{ when: { 'ui:widget': widget } }} value={{ when: '2026-10-31' }} />)
  }

  it('sets data-lmtq-alt outside production', () => {
    const previous = process.env.NODE_ENV
    process.env.NODE_ENV = 'development'
    try {
      renderAlt('alt-date')
      expect(document.querySelector('[data-lmtq-alt="date"]')).toBeTruthy()
      cleanup()
      clearFormModelCache()
      renderAlt('alt-datetime')
      expect(document.querySelector('[data-lmtq-alt="date"]')).toBeTruthy()
    } finally {
      process.env.NODE_ENV = previous
    }
  })

  it('omits data-lmtq-alt in production', () => {
    const previous = process.env.NODE_ENV
    process.env.NODE_ENV = 'production'
    try {
      renderAlt('alt-date')
      expect(document.querySelector('[data-lmtq-alt]')).toBeNull()
      expect(document.querySelector('.ant-picker')).toBeTruthy()
      cleanup()
      clearFormModelCache()
      renderAlt('alt-datetime')
      expect(document.querySelector('[data-lmtq-alt]')).toBeNull()
    } finally {
      process.env.NODE_ENV = previous
    }
  })
})
