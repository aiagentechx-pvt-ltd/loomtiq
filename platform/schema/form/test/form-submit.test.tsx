// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { validateSubmission } from '@loomtiq/schema-core'
import dataSchema from '../../core/fixtures/po.data-schema.json'
import uiSchema from '../../core/fixtures/po.ui-schema.json'
import { SchemaForm } from '../src/index.js'
import { clearFormModelCache } from '../src/model.js'

const stored = {
  poNumber: 'PO-10482',
  supplier: 'Northwind',
  status: 'open',
  orderDate: '2026-10-27',
  currency: 'USD',
  extractConfidence: 0.82,
  deliveryMethod: 'pickup',
  deliveryAddress: '1 Old Wharf',
  lines: [{ sku: 'GL-100', description: 'Glass', qty: 1, unitPrice: '10.00' }],
  total: 10,
}

afterEach(() => {
  cleanup()
  clearFormModelCache()
  vi.useRealTimers()
})

describe('server and schema errors', () => {
  it('shows a server readOnly error and a schema error on the right fields', async () => {
    render(
      <SchemaForm
        dataSchema={dataSchema}
        uiSchema={uiSchema}
        mode="edit"
        before={stored}
        value={{ ...stored, supplier: '' }}
        serverErrors={[{ pointer: '/status', keyword: 'readOnly', message: "This field can't be changed", params: {} }]}
      />,
    )
    const status = screen.getByText('Status').closest('[data-pointer="/status"]')
    expect(status?.textContent).toContain("This field can't be changed")
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }))
    await vi.waitFor(() => expect(screen.getByText('Supplier').closest('[data-pointer="/supplier"]')?.textContent).toContain('Supplier is required'))
    expect(status?.textContent).not.toContain('Supplier is required')
  })
})

describe('line items', () => {
  it('edits, adds, and removes rows within min and max', async () => {
    const user = userEvent.setup()
    render(<SchemaForm dataSchema={dataSchema} uiSchema={uiSchema} mode="edit" value={stored} before={stored} />)
    const sku = screen.getByLabelText('SKU')
    await user.clear(sku)
    await user.type(sku, 'GL-999')
    expect(screen.getByLabelText('SKU')).toHaveValue('GL-999')
    await user.click(screen.getByRole('button', { name: 'Add row' }))
    expect(screen.getAllByLabelText('SKU')).toHaveLength(2)
    await user.click(screen.getAllByRole('button', { name: 'Remove' })[1]!)
    expect(screen.getAllByLabelText('SKU')).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Remove' })).toBeDisabled()
  })
})

describe('armed action', () => {
  it('arms on a key, confirms with Enter, and clears on blur and after 5 s', () => {
    vi.useFakeTimers()
    const onAction = vi.fn()
    render(
      <SchemaForm
        dataSchema={dataSchema}
        uiSchema={uiSchema}
        mode="edit"
        value={stored}
        actions={[{ id: 'reject', label: 'Reject', destructive: true }]}
        onAction={onAction}
      />,
    )
    const button = screen.getByRole('button', { name: 'Reject' })
    fireEvent.keyDown(button, { key: 'Enter' })
    expect(onAction).not.toHaveBeenCalled()
    expect(screen.getByRole('status').textContent).toBe('Press Enter to confirm')
    fireEvent.blur(button)
    expect(screen.queryByRole('status')).toBeNull()
    fireEvent.keyDown(button, { key: 'Enter' })
    expect(screen.getByRole('status')).toBeTruthy()
    act(() => {
      vi.advanceTimersByTime(5000)
    })
    expect(screen.queryByText('Press Enter to confirm')).toBeNull()
    fireEvent.keyDown(button, { key: 'Enter' })
    act(() => {
      vi.advanceTimersByTime(400)
    })
    fireEvent.keyDown(button, { key: 'Enter' })
    expect(onAction).toHaveBeenCalledWith('reject')
  })
})

describe('purchase order labels', () => {
  it('renders the purchase order and the stripped pair with the same fields, order, and labels', () => {
    const record = { ...stored, deliveryMethod: 'courier' }
    const full = render(<SchemaForm dataSchema={dataSchema} uiSchema={uiSchema} mode="edit" value={record} before={record} />)
    const fullOrder = pointers(full.container)
    expect(fullOrder).toEqual([
      '/poNumber',
      '/supplier',
      '/status',
      '/orderDate',
      '/currency',
      '/extractConfidence',
      '/deliveryMethod',
      '/deliveryAddress',
      '/lines',
      '/total',
    ])
    expect(screen.getByText('Method')).toBeTruthy()
    expect(screen.getByText('US dollar')).toBeTruthy()
    expect(screen.getByText('PO number').closest('[data-pointer="/poNumber"]')?.textContent).toContain('read-only')
    full.unmount()
    render(<SchemaForm dataSchema={strip(dataSchema)} uiSchema={strip(uiSchema)} mode="edit" value={record} before={record} />)
    expect(pointers(document.body)).toEqual(fullOrder)
    expect(screen.getByText('Method')).toBeTruthy()
    expect(screen.getByText('US dollar')).toBeTruthy()
    expect(screen.getByLabelText('Address')).toBeTruthy()
  })
})

describe('submit mode', () => {
  it('submits once when the button is clicked twice while the request is pending', async () => {
    const onSubmit = vi.fn(() => new Promise<void>(() => undefined))
    render(
      <SchemaForm
        dataSchema={simpleSchema}
        uiSchema={simpleUi}
        mode="submit"
        value={{ title: 'Hello' }}
        onSubmit={onSubmit}
      />,
    )
    const button = screen.getByRole('button', { name: 'Submit' })
    fireEvent.click(button)
    fireEvent.click(button)
    const form = button.closest('form')
    if (form) fireEvent.submit(form)
    await vi.waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1))
  })

  it('round-trips a draft, including a value the form can no longer place', async () => {
    const user = userEvent.setup()
    const onSaveDraft = vi.fn()
    const first = render(
      <SchemaForm dataSchema={simpleSchema} uiSchema={simpleUi} mode="submit" onSaveDraft={onSaveDraft} />,
    )
    await user.type(screen.getByLabelText(/^Title/), 'Draft title')
    await user.click(screen.getByRole('button', { name: 'Save draft' }))
    expect(onSaveDraft).toHaveBeenCalled()
    const partial = onSaveDraft.mock.calls[0]?.[0] as { title?: string }
    first.unmount()
    render(
      <SchemaForm
        dataSchema={simpleSchema}
        uiSchema={simpleUi}
        mode="submit"
        draft={{ ...partial, obsolete: 'kept aside' }}
        onSaveDraft={onSaveDraft}
      />,
    )
    expect(screen.getByLabelText(/^Title/)).toHaveValue('Draft title')
    expect(screen.getByText('Could not place obsolete')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Save draft' }))
    expect(onSaveDraft.mock.calls.at(-1)?.[0]).toMatchObject({ title: 'Draft title', obsolete: 'kept aside' })
  })

  it('returns the same errors as validateSubmission for the conformance fixtures', async () => {
    const created = {
      supplier: '',
      orderDate: '2026-10-28',
      currency: 'USD',
      deliveryMethod: 'courier',
      lines: [
        { sku: 'GL-220', qty: 4, unitPrice: '112.50' },
        { sku: 'GL-221', qty: 0, unitPrice: '19.99', discount: 5 },
      ],
      total: 469.99,
    }
    render(<SchemaForm dataSchema={dataSchema} uiSchema={uiSchema} mode="submit" value={created} />)
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }))
    const expected = await validateSubmission({ dataSchema, uiSchema, record: created })
    await vi.waitFor(() => {
      const text = document.querySelector('.lmtq-form-summary')?.textContent ?? ''
      for (const error of expected) expect(text).toContain(error.message)
    })
  })
})

const simpleSchema = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  type: 'object',
  additionalProperties: false,
  required: ['title'],
  properties: { title: { type: 'string', title: 'Title', minLength: 1 } },
}

const simpleUi = { 'ui:order': ['title', '*'] }

function pointers(container: ParentNode): string[] {
  return [...container.querySelectorAll('.lmtq-form-fields > [data-pointer]')].map((node) => node.getAttribute('data-pointer') ?? '')
}

function strip(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => strip(item))
  if (!value || typeof value !== 'object') return value
  const out: Record<string, unknown> = {}
  for (const [key, child] of Object.entries(value)) {
    if (key === 'x-loomtiq' || key === 'ui:loomtiq') continue
    out[key] = strip(child)
  }
  return out
}
