// @vitest-environment jsdom
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { validateSubmission } from '@loomtiq/schema-core'
import { SchemaForm } from '../src/index.js'
import { plainCopy } from '../src/plain.js'
import { localDateTimeToOffset } from '../src/datetime.js'
import { clearFormModelCache } from '../src/model.js'
import { LIMITS } from '@loomtiq/schema-core'

const datetimeUrl = pathToFileURL(join(import.meta.dirname, '..', 'src', 'datetime.ts')).href

afterEach(() => {
  cleanup()
  clearFormModelCache()
})

describe('date-time', () => {
  it('converts a local datetime-local value to UTC and back under Asia/Kolkata', () => {
    const script = `
      const { localDateTimeToOffset, offsetDateTimeToLocal } = await import('${datetimeUrl}')
      const stored = localDateTimeToOffset('2026-10-29T10:30')
      if (stored !== '2026-10-29T05:00:00.000Z') throw new Error(stored)
      const shown = offsetDateTimeToLocal(stored)
      if (shown !== '2026-10-29T10:30') throw new Error(shown)
    `
    execFileSync(process.execPath, ['--experimental-strip-types', '--input-type=module', '-e', script], {
      cwd: process.cwd(),
      env: { ...process.env, TZ: 'Asia/Kolkata' },
      encoding: 'utf8',
    })
    expect(localDateTimeToOffset('2026-10-29T10:30')).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/)
  })

  it('submits a required date-time field', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    const schema = {
      type: 'object',
      required: ['at'],
      properties: { at: { type: 'string', format: 'date-time', title: 'At' } },
    }
    render(<SchemaForm dataSchema={schema} uiSchema={{ at: { 'ui:widget': 'datetime' } }} mode="submit" onSubmit={onSubmit} />)
    await user.type(screen.getByLabelText(/^At/), '2026-10-29T10:30{Enter}')
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }))
    await vi.waitFor(() => expect(onSubmit).toHaveBeenCalled())
    const record = onSubmit.mock.calls[0]?.[0] as { at: string }
    expect(record.at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/)
    expect(record.at.includes('+') || record.at.endsWith('Z')).toBe(true)
  })
})

describe('size gates', () => {
  it('rejects a deep or oversized default, draft, and initial value before walking it', () => {
    let deep: unknown = { leaf: true }
    for (let index = 0; index < 20000; index += 1) deep = { child: deep }
    const huge = { title: 'x'.repeat(3 * 1024 * 1024) }
    for (const prop of ['defaultValue', 'draft', 'initialValues'] as const) {
      const deepView = render(<SchemaForm dataSchema={{ type: 'object', properties: { title: { type: 'string' } } }} uiSchema={{}} {...{ [prop]: deep }} />)
      expect(deepView.getByRole('alert').textContent).toMatch(/nested too deeply/i)
      deepView.unmount()
      const hugeView = render(
        <SchemaForm dataSchema={{ type: 'object', properties: { title: { type: 'string' } } }} uiSchema={{}} mode={prop === 'initialValues' ? 'submit' : 'edit'} {...{ [prop]: huge }} />,
      )
      expect(hugeView.getByRole('alert').textContent).toContain('Record is too large')
      hugeView.unmount()
    }
    expect(() => plainCopy(deep)).toThrow(/nested too deeply/)
    expect(LIMITS.maxRecordDepth).toBeGreaterThan(0)
  })
})

describe('property names', () => {
  it('renders, edits, and submits names with dot, bracket, slash, and tilde', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    const schema = {
      type: 'object',
      additionalProperties: false,
      properties: {
        'a.b': { type: 'string', title: 'Dot' },
        'x[0]': { type: 'string', title: 'Bracket' },
        'p/q': { type: 'string', title: 'Slash' },
        't~1': { type: 'string', title: 'Tilde' },
      },
    }
    render(
      <SchemaForm
        dataSchema={schema}
        uiSchema={{ 'ui:order': ['a.b', 'x[0]', 'p/q', 't~1'] }}
        mode="submit"
        value={{ 'a.b': 'A', 'x[0]': 'B', 'p/q': 'C', 't~1': 'D' }}
        onSubmit={onSubmit}
      />,
    )
    expect(screen.getByLabelText('Dot')).toHaveValue('A')
    expect(screen.getByLabelText('Bracket')).toHaveValue('B')
    expect(screen.getByLabelText('Slash')).toHaveValue('C')
    expect(screen.getByLabelText('Tilde')).toHaveValue('D')
    await user.clear(screen.getByLabelText('Dot'))
    await user.type(screen.getByLabelText('Dot'), 'AA')
    await user.clear(screen.getByLabelText('Bracket'))
    await user.type(screen.getByLabelText('Bracket'), 'BB')
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }))
    await vi.waitFor(() => expect(onSubmit).toHaveBeenCalled())
    expect(onSubmit.mock.calls[0]?.[0]).toMatchObject({ 'a.b': 'AA', 'x[0]': 'BB', 'p/q': 'C', 't~1': 'D' })
  })
})

describe('review behaviour', () => {
  it('omits an optional read-only default, keeps a required one, and rejects a required read-only field with no default', async () => {
    const onSubmit = vi.fn()
    const schema = {
      type: 'object',
      additionalProperties: false,
      required: ['title', 'code'],
      properties: {
        note: { type: 'string', title: 'Note', readOnly: true, default: 'keep' },
        code: { type: 'string', title: 'Code', readOnly: true, default: 'C1' },
        title: { type: 'string', title: 'Title' },
      },
    }
    const view = render(<SchemaForm dataSchema={schema} uiSchema={{}} mode="submit" value={{ title: 'Hello', note: 'keep', code: 'C1' }} onSubmit={onSubmit} />)
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }))
    await vi.waitFor(() => expect(onSubmit).toHaveBeenCalled())
    const payload = onSubmit.mock.calls[0]?.[0] as { note?: string; code?: string; title: string }
    expect(payload.note).toBeUndefined()
    expect(payload.code).toBe('C1')
    expect(await validateSubmission({ dataSchema: schema, uiSchema: {}, record: { title: 'Hello', code: 'C1' } })).toEqual([])
    view.unmount()
    render(
      <SchemaForm
        dataSchema={{ type: 'object', required: ['id'], properties: { id: { type: 'string', title: 'Id', readOnly: true } } }}
        uiSchema={{}}
        mode="submit"
      />,
    )
    expect(screen.getByText('A required read-only field needs a default')).toBeTruthy()
  })

  it('keeps a real field named lmtqCompanyWebsite', async () => {
    const onSubmit = vi.fn()
    render(
      <SchemaForm
        dataSchema={{ type: 'object', properties: { lmtqCompanyWebsite: { type: 'string', title: 'Site' } } }}
        uiSchema={{}}
        mode="submit"
        honeypot
        value={{ lmtqCompanyWebsite: 'https://example.com' }}
        onSubmit={onSubmit}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }))
    await vi.waitFor(() => expect(onSubmit).toHaveBeenCalled())
    expect(onSubmit.mock.calls[0]?.[0]).toMatchObject({ lmtqCompanyWebsite: 'https://example.com' })
  })

  it('marks the invalid field and shows a retry when beforeSubmit rejects', async () => {
    const schema = { type: 'object', required: ['title'], properties: { title: { type: 'string', title: 'Title', minLength: 1 } } }
    const view = render(<SchemaForm dataSchema={schema} uiSchema={{}} mode="submit" value={{ title: '' }} />)
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }))
    await vi.waitFor(() => expect(screen.getByLabelText(/^Title/)).toHaveAttribute('aria-invalid', 'true'))
    view.unmount()
    const onSubmit = vi.fn()
    render(
      <SchemaForm
        dataSchema={schema}
        uiSchema={{}}
        mode="submit"
        value={{ title: 'Hello' }}
        beforeSubmit={() => Promise.reject(new Error('captcha down'))}
        onSubmit={onSubmit}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }))
    await vi.waitFor(() => expect(screen.getByText('Something went wrong. Try again.')).toBeTruthy())
    expect(screen.getByRole('button', { name: 'Submit' })).toBeEnabled()
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('focuses an error in a virtualised row from the summary', async () => {
    const lines = Array.from({ length: 130 }, (_, index) => ({ sku: index === 120 ? '' : `S${index}` }))
    const schema = {
      type: 'object',
      properties: {
        lines: {
          type: 'array',
          title: 'Lines',
          items: { type: 'object', required: ['sku'], properties: { sku: { type: 'string', title: 'SKU', minLength: 1 } } },
        },
      },
    }
    const ui = { lines: { 'ui:loomtiq': { grid: { columns: [{ field: 'sku' }] } } } }
    const height = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight')
    const scrollHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollHeight')
    const scrollTo = HTMLElement.prototype.scrollTo
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
      configurable: true,
      get() {
        return (this as HTMLElement).classList?.contains('lmtq-form-lines-virtual') ? 240 : 48
      },
    })
    Object.defineProperty(HTMLElement.prototype, 'scrollHeight', {
      configurable: true,
      get() {
        return (this as HTMLElement).classList?.contains('lmtq-form-lines-virtual') ? 10000 : 48
      },
    })
    HTMLElement.prototype.scrollTo = function scrollTo(options?: ScrollToOptions | number) {
      if (typeof options === 'object' && options && typeof options.top === 'number') this.scrollTop = options.top
      this.dispatchEvent(new Event('scroll'))
    }
    try {
      render(<SchemaForm dataSchema={schema} uiSchema={ui} mode="edit" value={{ lines }} before={{ lines }} />)
      fireEvent.click(screen.getByRole('button', { name: 'Submit' }))
      const summary = await vi.waitFor(() => {
        const button = document.querySelector('.lmtq-form-summary button')
        expect(button).toBeTruthy()
        return button as HTMLButtonElement
      })
      fireEvent.click(summary)
      await vi.waitFor(() => expect(document.activeElement?.getAttribute('id')).toContain('sku'))
    } finally {
      HTMLElement.prototype.scrollTo = scrollTo
      if (height) Object.defineProperty(HTMLElement.prototype, 'clientHeight', height)
      if (scrollHeight) Object.defineProperty(HTMLElement.prototype, 'scrollHeight', scrollHeight)
    }
  })

  it('moves the caret at the edge and restores the previous value on Escape', async () => {
    const user = userEvent.setup()
    const schema = {
      type: 'object',
      properties: {
        lines: {
          type: 'array',
          items: {
            type: 'object',
            properties: { sku: { type: 'string', title: 'SKU' }, note: { type: 'string', title: 'Note' } },
          },
        },
      },
    }
    const ui = { lines: { 'ui:loomtiq': { grid: { columns: [{ field: 'sku' }, { field: 'note' }] } } } }
    render(<SchemaForm dataSchema={schema} uiSchema={ui} value={{ lines: [{ sku: 'AB', note: 'N' }] }} />)
    const sku = screen.getByLabelText('SKU')
    sku.focus()
    await user.type(sku, 'Z')
    fireEvent.keyDown(sku, { key: 'Escape' })
    expect(screen.getByLabelText('SKU')).toHaveValue('AB')
    const note = screen.getByLabelText<HTMLInputElement>('Note')
    note.focus()
    note.setSelectionRange(1, 1)
    fireEvent.keyDown(note, { key: 'ArrowLeft' })
    expect(document.activeElement).toBe(note)
    note.setSelectionRange(0, 0)
    fireEvent.keyDown(note, { key: 'ArrowLeft' })
    expect(document.activeElement).toBe(screen.getByLabelText('SKU'))
  })

  it('does not round a decimal total', () => {
    const schema = {
      type: 'object',
      properties: {
        lines: {
          type: 'array',
          items: {
            type: 'object',
            properties: { qty: { type: 'string', title: 'Qty', pattern: '^-?(0|[1-9][0-9]*)(\\.[0-9]{1,2})?$', 'x-loomtiq': { type: 'decimal', scale: 2 } } },
          },
        },
      },
    }
    const ui = {
      lines: { 'ui:loomtiq': { grid: { columns: [{ field: 'qty' }], totals: [{ column: 'qty', op: 'sum', label: 'Sum' }] } } },
    }
    render(<SchemaForm dataSchema={schema} uiSchema={ui} value={{ lines: [{ qty: '1.50' }, { qty: '1.25' }] }} />)
    expect(screen.getByText(/Sum:/).textContent).toContain('2.75')
  })

  it('formats a read-only date and shows an unknown widget on a boolean', () => {
    render(
      <SchemaForm
        dataSchema={{
          type: 'object',
          properties: {
            when: { type: 'string', format: 'date', title: 'When', readOnly: true },
            ok: { type: 'boolean', title: 'Ok' },
          },
        }}
        uiSchema={{ when: { 'ui:loomtiq': { display: 'date' } }, ok: { 'ui:widget': 'supplierPicker' } }}
        value={{ when: '2026-10-28', ok: true }}
      />,
    )
    expect(screen.getByText('28 Oct 2026')).toBeTruthy()
    expect(screen.getAllByText('Widget "supplierPicker" is not available').length).toBeGreaterThan(0)
  })

  it('leaves an untouched checkbox out of the submission and clears undo after submit', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    const schema = {
      type: 'object',
      properties: {
        ok: { type: 'boolean', title: 'Ok' },
        lines: { type: 'array', minItems: 1, maxItems: 2, items: { type: 'object', properties: { sku: { type: 'string', title: 'SKU' } } } },
      },
    }
    const ui = { lines: { 'ui:loomtiq': { grid: { columns: [{ field: 'sku' }] } } } }
    render(<SchemaForm dataSchema={schema} uiSchema={ui} mode="submit" value={{ lines: [{ sku: 'A' }, { sku: 'B' }] }} onSubmit={onSubmit} />)
    await user.click(screen.getAllByRole('button', { name: 'Remove' })[1]!)
    expect(screen.getByRole('button', { name: 'Undo remove' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }))
    await vi.waitFor(() => expect(onSubmit).toHaveBeenCalled())
    expect(onSubmit.mock.calls[0]?.[0]).not.toHaveProperty('ok')
    expect(screen.queryByRole('button', { name: 'Undo remove' })).toBeNull()
  })
})
