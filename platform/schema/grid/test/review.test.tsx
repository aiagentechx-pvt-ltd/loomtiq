// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SchemaDataSource } from '@loomtiq/schema-core'
import { layout, queueProps, queueRows } from './support/fixture.js'
import { schemaAt } from '../src/columns.js'
import { countAt } from '../src/count.js'
import { cachedSortValue, presentCell } from '../src/format.js'
import { LOOKUP_FAILED, LOOKUP_UNCONFIGURED, useLookupText } from '../src/lookup.js'
import type { ColumnModel } from '../src/columns.js'
import { commandFor } from '../src/keyboard.js'
import { safeHttpUrl, useArmedAction, type SchemaGridProps } from '../src/index.js'
import { toGridQuery } from '../src/query.js'
import { SchemaGrid } from '../src/index.js'
import { PaintTh } from '../src/paint.js'
import { mockViewport } from './dom.js'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const schema = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  'x-loomtiq': { version: 1 },
  type: 'object',
  additionalProperties: false,
  properties: {
    id: { type: 'string' },
    name: { type: 'string', title: 'Name' },
    when: { type: 'string', format: 'date-time' },
    ordered: { type: 'string', format: 'date' },
    amount: { type: 'string', pattern: '^-?(0|[1-9][0-9]*)(\\.[0-9]{1,2})?$', 'x-loomtiq': { type: 'money', currency: 'USD', scale: 2 } },
    priced: { type: 'string', pattern: '^-?(0|[1-9][0-9]*)(\\.[0-9]{1,2})?$', 'x-loomtiq': { type: 'money', currencyPointer: '/currency', scale: 2 } },
    currency: { type: 'string' },
    tag: { type: 'string', enum: ['open', 'shut'] },
    score: { type: 'number', minimum: 0, maximum: 1 },
    region: { type: 'string' },
    supplier: {
      type: 'string',
      'x-loomtiq': { lookup: { source: 'dataset:suppliers', valueColumn: 'code' } },
    },
    note: { type: 'string' },
  },
} as const

const MONEY = { kind: 'money', scale: 2, signed: true } as const

function column(overrides: Partial<ColumnModel>): ColumnModel {
  return {
    id: 'c',
    pointer: '/name',
    label: 'Name',
    width: 120,
    pin: null,
    hidden: false,
    align: 'start',
    sortable: false,
    filterable: false,
    display: 'text',
    kind: 'field',
    tagRules: [],
    tagFallback: 'neutral',
    thresholds: { low: 0.7, mid: 0.85 },
    ...overrides,
  }
}

function grid(overrides: Partial<SchemaGridProps> = {}): SchemaGridProps {
    return {
    dataSchema: schema,
    label: 'Probe',
    locale: 'en-GB',
    virtualColumns: ['$select'],
    rows: [{ id: '1', name: 'Alpha' }],
    layout: {
      schemaVersion: 1,
      kind: 'grid',
      id: 'probe',
      rowKey: '/id',
      columns: [
        { id: 'c_sel', pointer: '$select' },
        { id: 'c_name', pointer: '/name', label: 'Name' },
      ],
    },
    ...overrides,
  }
}

const queryLayout = layout as unknown as Parameters<typeof toGridQuery>[0]

describe('stale presentation', () => {
  const row = {
    id: '1',
    ordered: '2026-10-28',
    amount: '1280.50',
    tag: 'open',
    score: 0.6,
  }
  const rows = [row]

  function props(patch: {
    dateStyle?: 'medium' | 'iso'
    currency?: string
    tone?: 'green' | 'red'
    low?: number
    locale?: string
  }): SchemaGridProps {
    return grid({
      locale: patch.locale ?? 'en-GB',
      rows,
      layout: {
        schemaVersion: 1,
        kind: 'grid',
        id: 'probe',
        rowKey: '/id',
        columns: [
          { id: 'c_date', pointer: '/ordered', label: 'Ordered', display: 'date', dateStyle: patch.dateStyle ?? 'medium' },
          { id: 'c_amt', pointer: '/amount', label: 'Amount', display: 'currency', currency: patch.currency ?? 'USD' },
          {
            id: 'c_tag',
            pointer: '/tag',
            label: 'Tag',
            display: 'tag',
            tagRules: [{ match: 'open', tone: patch.tone ?? 'green' }],
          },
          {
            id: 'c_score',
            pointer: '/score',
            label: 'Score',
            display: 'confidence',
            thresholds: { low: patch.low ?? 0.5, mid: 0.9 },
          },
        ],
      },
    })
  }

  it('rerenders the same rows when date, currency, tone, threshold, or locale changes', () => {
    const { rerender } = render(<SchemaGrid {...props({})} />)
    expect(screen.getByText('28 Oct 2026')).toBeTruthy()
    rerender(<SchemaGrid {...props({ dateStyle: 'iso' })} />)
    expect(screen.getByText('2026-10-28')).toBeTruthy()
    expect(screen.queryByText('28 Oct 2026')).toBeNull()

    const usd = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'USD' }).format(1280.5)
    const eur = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'EUR' }).format(1280.5)
    expect(screen.getByText(usd)).toBeTruthy()
    rerender(<SchemaGrid {...props({ dateStyle: 'iso', currency: 'EUR' })} />)
    expect(screen.getByText(eur)).toBeTruthy()
    expect(screen.queryByText(usd)).toBeNull()

    expect(document.querySelector('.lmtq-grid-tone-green')).toBeTruthy()
    rerender(<SchemaGrid {...props({ dateStyle: 'iso', currency: 'EUR', tone: 'red' })} />)
    expect(document.querySelector('.lmtq-grid-tone-red')).toBeTruthy()
    expect(document.querySelector('.lmtq-grid-tone-green')).toBeNull()

    expect(document.querySelector('.lmtq-grid-confidence-mid')).toBeTruthy()
    rerender(<SchemaGrid {...props({ dateStyle: 'iso', currency: 'EUR', tone: 'red', low: 0.85 })} />)
    expect(document.querySelector('.lmtq-grid-confidence-low')).toBeTruthy()
    expect(document.querySelector('.lmtq-grid-confidence-mid')).toBeNull()

    const de = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(1280.5).replace(/\s/g, ' ')
    rerender(<SchemaGrid {...props({ dateStyle: 'iso', currency: 'EUR', tone: 'red', low: 0.85, locale: 'de-DE' })} />)
    const amounts = [...document.querySelectorAll('.lmtq-grid-num')].map((node) => (node.textContent ?? '').replace(/\s/g, ' '))
    expect(amounts).toContain(de)
    expect(screen.queryByText(eur)).toBeNull()
  })

  it('sort cache follows the column pointer', () => {
    const record = { name: 'Alpha', note: 'Beta' }
    const base = column({ id: 'c', pointer: '/name' })
    expect(cachedSortValue(record, base)).toBe('Alpha')
    expect(cachedSortValue(record, { ...base, pointer: '/note' })).toBe('Beta')
  })
})

describe('row keys', () => {
  it('a grid requires a rowKey', () => {
    render(
      <SchemaGrid
        {...grid({
          layout: { schemaVersion: 1, kind: 'grid', id: 'probe', columns: [{ id: 'c_name', pointer: '/name', label: 'Name' }] },
        })}
      />,
    )
    expect(screen.getByRole('alert').textContent).toContain('A rowKey is required')
    expect(screen.queryByRole('grid')).toBeNull()
  })

  it('rejects a missing, empty, or duplicate row key', () => {
    render(<SchemaGrid {...grid({ rows: [{ id: '1' }, {}, { id: '' }, { id: '2' }, { id: '1' }] })} />)
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toContain('Row 2 has no value for rowKey /id')
    expect(alert.textContent).toContain('Row 3 has no value for rowKey /id')
    expect(alert.textContent).toContain('Duplicate row key "1"')
    expect(screen.queryByRole('grid')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull()
  })

  it('keeps selection on the row key when a row is prepended', async () => {
    const user = userEvent.setup()
    const first = [
      { id: 'a', name: 'Alpha' },
      { id: 'b', name: 'Beta' },
    ]
    function Harness() {
      const [rows, setRows] = useState(first)
      return (
        <>
          <button type="button" onClick={() => setRows([{ id: 'z', name: 'Zed' }, ...rows])}>
            Prepend
          </button>
          <SchemaGrid {...grid({ rows })} />
        </>
      )
    }
    render(<Harness />)
    await user.click(screen.getByRole('checkbox', { name: 'Select row b' }))
    expect(screen.getByRole('checkbox', { name: 'Select row b' })).toBeChecked()
    await user.click(screen.getByRole('button', { name: 'Prepend' }))
    expect(screen.getByRole('checkbox', { name: 'Select row b' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Select row z' })).not.toBeChecked()
  })
})

describe('useArmedAction hardening', () => {
  function Decide({ onConfirm }: { onConfirm: () => void }) {
    const armed = useArmedAction({ onConfirm })
    return (
      <button type="button" {...armed.buttonProps}>
        Decide
      </button>
    )
  }

  it('repeated Enter does not confirm an armed action', () => {
    vi.useFakeTimers()
    const onConfirm = vi.fn()
    render(<Decide onConfirm={onConfirm} />)
    const button = screen.getByRole('button', { name: 'Decide' })
    fireEvent.keyDown(button, { key: 'Enter', repeat: false })
    act(() => {
      vi.advanceTimersByTime(400)
    })
    fireEvent.keyDown(button, { key: 'Enter', repeat: true })
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('armed action waits 400 ms', () => {
    vi.useFakeTimers()
    const onConfirm = vi.fn()
    render(<Decide onConfirm={onConfirm} />)
    const button = screen.getByRole('button', { name: 'Decide' })
    fireEvent.click(button)
    fireEvent.click(button)
    expect(onConfirm).not.toHaveBeenCalled()
    act(() => {
      vi.advanceTimersByTime(400)
    })
    fireEvent.click(button)
    expect(onConfirm).toHaveBeenCalledOnce()
  })
})

describe('links', () => {
  it('link length rejects 2048', () => {
    const value = `https://example.com/${'a'.repeat(2100)}`
    expect(value.length).toBeGreaterThan(2048)
    expect(safeHttpUrl(value)).toBeNull()
  })

  it('link control characters are not links', () => {
    expect(safeHttpUrl('https://example.com/a\nb')).toBeNull()
    expect(safeHttpUrl('https://example.com/\u007f')).toBeNull()
  })

  it('link href is the parsed url', () => {
    expect(safeHttpUrl('https://example.com')).toBe('https://example.com/')
  })

  it('link rejects credentials', () => {
    expect(safeHttpUrl('https://user:pass@evil.com/')).toBeNull()
    expect(safeHttpUrl('https://trusted.example@evil.com/')).toBeNull()
  })
})

describe('guards and fallbacks', () => {
  it('schema walk rejects unsafe keys', () => {
    const properties = {}
    Object.defineProperty(properties, '__proto__', {
      value: { type: 'string', title: 'Pwned' },
      enumerable: true,
    })
    expect(schemaAt({ type: 'object', properties }, '/__proto__')).toBeUndefined()
  })

  it('count rejects unsafe keys', () => {
    const poisoned = {}
    Object.defineProperty(poisoned, '__proto__', { value: [1, 2, 3], enumerable: true })
    expect(countAt({ bag: [poisoned] }, '/bag/*/__proto__')).toBe(0)
  })

  it('virtual column without a resolver is an error', () => {
    render(
      <SchemaGrid
        {...grid({
          virtualColumns: ['$status'],
          rows: [{ id: '1', name: 'Alpha', $status: 'LEAKED' }],
          layout: {
            schemaVersion: 1,
            kind: 'grid',
            id: 'probe',
            rowKey: '/id',
            columns: [{ id: 'c_status', pointer: '$status', label: 'Status', display: 'badge' }],
          },
        })}
      />,
    )
    expect(screen.getByText('No resolver for this column')).toBeTruthy()
    expect(screen.queryByText('LEAKED')).toBeNull()
  })

  it('empty tag values render an empty cell', () => {
    const view = presentCell({ tag: ['', null] }, column({ pointer: '/tag', display: 'tags' }))
    expect(view.kind).toBe('empty')
  })

  it('tag chips stop at 3', () => {
    const view = presentCell({ tag: ['a', 'b', 'c', 'd'] }, column({ pointer: '/tag', display: 'tags', tagFallback: 'neutral' }))
    expect(view.kind).toBe('tags')
    if (view.kind === 'tags') {
      expect(view.chips).toHaveLength(3)
      expect(view.extra).toBe(1)
    }
  })

  it('confidence outside 0 to 1 warns', () => {
    const view = presentCell({ score: 1.4 }, column({ pointer: '/score', display: 'confidence' }))
    expect(view.kind).toBe('confidence-warn')
  })

  it('Escape clears search and selection', async () => {
    const user = userEvent.setup()
    render(<SchemaGrid {...queueProps} hasMore={false} />)
    const search = screen.getByRole('searchbox', { name: 'Search loaded rows' })
    await user.type(search, 'harbour')
    expect(screen.getByText('PO-10003')).toBeTruthy()
    search.blur()
    document.querySelector<HTMLElement>('[data-lmtq-active="true"]')?.focus()
    await user.keyboard('{Escape}')
    expect((search as HTMLInputElement).value).toBe('')
    expect(screen.getByText('PO-10001')).toBeTruthy()
  })

  it('modifier keys do not move the grid', () => {
    expect(commandFor('j', { ctrlKey: true })).toEqual({ type: 'ignore' })
    render(<SchemaGrid {...queueProps} hasMore={false} />)
    const active = document.querySelector<HTMLElement>('[data-lmtq-active="true"]')
    active?.focus()
    const before = document.querySelector('tbody .lmtq-grid-row')?.textContent
    fireEvent.keyDown(active ?? document.body, { key: 'j', ctrlKey: true, bubbles: true })
    expect(document.querySelector('tbody .lmtq-grid-row')?.textContent).toBe(before)
  })

  it('Escape closes keyboard help', async () => {
    const user = userEvent.setup()
    render(<SchemaGrid {...queueProps} hasMore={false} />)
    await user.click(screen.getByRole('button', { name: 'Keyboard help' }))
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape', bubbles: true })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('Escape closes the bulk dialog', async () => {
    const user = userEvent.setup()
    const onAction = vi.fn()
    render(<SchemaGrid {...queueProps} hasMore={false} onAction={onAction} />)
    await user.click(screen.getByRole('checkbox', { name: 'Select row r1' }))
    await user.click(screen.getByRole('button', { name: 'Approve' }))
    fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape', bubbles: true })
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(onAction).not.toHaveBeenCalled()
  })

  it('Enter on Cancel cancels the bulk dialog', async () => {
    const user = userEvent.setup()
    const onAction = vi.fn()
    render(<SchemaGrid {...queueProps} hasMore={false} onAction={onAction} />)
    await user.click(screen.getByRole('checkbox', { name: 'Select row r1' }))
    const approve = screen.getByRole('button', { name: 'Approve' })
    await user.click(approve)
    const cancel = screen.getByRole('button', { name: 'Cancel' })
    fireEvent.keyDown(cancel, { key: 'Enter', bubbles: true })
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(onAction).not.toHaveBeenCalled()
    expect(approve).toHaveFocus()
  })

  it('query search is capped at 200 characters', () => {
    const query = toGridQuery(queryLayout, [], [], [], `${'q'.repeat(250)}`)
    expect(query.q?.length).toBe(200)
  })

  it('query sort is capped at 3', () => {
    const query = toGridQuery(
      queryLayout,
      [],
      [
        { id: 'a', desc: false },
        { id: 'b', desc: false },
        { id: 'c', desc: true },
        { id: 'd', desc: false },
      ],
      [],
      '',
    )
    expect(query.sort).toHaveLength(3)
  })

  it('query filters are capped at 20', () => {
    const filters = Array.from({ length: 25 }, (_, index) => ({ id: `f${index}`, value: 'x' }))
    const query = toGridQuery(queryLayout, [], [], filters, '')
    expect(query.filters).toHaveLength(20)
  })

  it('missing currency code is an error', () => {
    render(
      <SchemaGrid
        {...grid({
          rows: [{ id: '1', bare: '10.00', priced: '12.00', currency: 'usd' }],
          dataSchema: {
            ...schema,
            properties: { ...schema.properties, bare: { type: 'string', pattern: '^-?(0|[1-9][0-9]*)(\\.[0-9]{1,2})?$', 'x-loomtiq': { type: 'money', scale: 2 } } },
          },
          layout: {
            schemaVersion: 1,
            kind: 'grid',
            id: 'probe',
            rowKey: '/id',
            columns: [
              { id: 'c_bare', pointer: '/bare', label: 'Bare', display: 'currency' },
              { id: 'c_price', pointer: '/priced', label: 'Priced', display: 'currency' },
            ],
          },
        })}
      />,
    )
    expect(screen.getByText('Missing currency code')).toBeTruthy()
    expect(screen.getByText('Invalid currency code')).toBeTruthy()
    expect(screen.queryByText(/^10[.]00$/)).toBeNull()
  })

  it('selection keeps a __proto__ row id', () => {
    render(
      <SchemaGrid
        {...grid({
          rows: [{ id: '__proto__', name: 'Proto' }],
          selectedIds: ['__proto__'],
        })}
      />,
    )
    expect(document.querySelector('[aria-selected="true"]')).toBeTruthy()
    expect(screen.getByText('Proto')).toBeTruthy()
  })

  it('search ignores hidden columns', async () => {
    const user = userEvent.setup()
    const hidden = {
      ...layout,
      columns: layout.columns.map((column) => (column.id === 'c_region' ? { ...column, hidden: true } : column)),
    }
    render(<SchemaGrid {...queueProps} hasMore={false} layout={hidden} />)
    await user.type(screen.getByRole('searchbox', { name: 'Search loaded rows' }), 'americas')
    expect(screen.queryByText('PO-10003')).toBeNull()
    expect(screen.getByText(/No rows match filters/)).toBeTruthy()
  })

  it('#159 TC1 a search follows the columns the user shows and hides', async () => {
    const user = userEvent.setup()
    render(<SchemaGrid {...queueProps} hasMore={false} />)
    const search = screen.getByRole('searchbox', { name: 'Search loaded rows' })
    await user.type(search, 'americas')
    expect(screen.getByText('PO-10003')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Columns' }))
    await user.click(screen.getByRole('checkbox', { name: 'Region' }))
    await user.clear(search)
    await user.type(search, 'americas')
    expect(screen.getByText(/No rows match filters/)).toBeTruthy()
    await user.click(screen.getByRole('checkbox', { name: 'Region' }))
    await user.clear(search)
    await user.type(search, 'americas')
    expect(screen.getByText('PO-10003')).toBeTruthy()
  })

  it('shows a failure marker without an error string and drops successful rows', async () => {
    const user = userEvent.setup()
    function Harness() {
      const [selected, setSelected] = useState<string[]>(['r1', 'r2'])
      const [results, setResults] = useState<{ id: string; ok: boolean; error?: string }[]>([])
      return (
        <>
          <button type="button" onClick={() => setResults([{ id: 'r1', ok: true }, { id: 'r2', ok: false }])}>
            Results
          </button>
          <SchemaGrid {...queueProps} hasMore={false} selectedIds={selected} onSelectionChange={setSelected} rowResults={results} />
        </>
      )
    }
    render(<Harness />)
    expect(screen.getByRole('checkbox', { name: 'Select row r1' })).toBeChecked()
    await user.click(screen.getByRole('button', { name: 'Results' }))
    expect(screen.getByRole('checkbox', { name: 'Select row r1' })).not.toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Select row r2' })).toBeChecked()
    expect(document.querySelector('.lmtq-grid-row-error')?.textContent).toBe('Failed')
  })
})

describe('cards, aria, and copy', () => {
  it('counts header rows in aria-rowcount and aria-rowindex', () => {
    render(<SchemaGrid {...queueProps} hasMore={false} />)
    expect(screen.getByRole('grid').getAttribute('aria-rowcount')).toBe(String(queueRows.length + 2))
    expect(document.querySelector('tbody .lmtq-grid-row')?.getAttribute('aria-rowindex')).toBe('3')
    const headers = document.querySelectorAll('thead tr')
    expect(headers[0]?.getAttribute('aria-rowindex')).toBe('1')
    expect(headers[1]?.getAttribute('aria-rowindex')).toBe('2')
  })

  it('keeps checkboxes out of the tab order', () => {
    render(<SchemaGrid {...queueProps} hasMore={false} />)
    expect(screen.getByRole('checkbox', { name: 'Select all loaded rows' }).getAttribute('tabindex')).toBe('-1')
    expect(screen.getByRole('checkbox', { name: 'Select row r1' }).getAttribute('tabindex')).toBe('-1')
  })

  it('hides the hasMore notice in server mode', () => {
    render(<SchemaGrid {...queueProps} mode="server" hasMore />)
    expect(screen.queryByText(/within the \d+ loaded rows/)).toBeNull()
  })

  it('truncates the title attribute', () => {
    const note = 'n'.repeat(240)
    render(
      <SchemaGrid
        {...grid({
          rows: [{ id: '1', note }],
          layout: {
            schemaVersion: 1,
            kind: 'grid',
            id: 'probe',
            rowKey: '/id',
            columns: [{ id: 'c_note', pointer: '/note', label: 'Note' }],
          },
        })}
      />,
    )
    const title = screen.getByText(note).getAttribute('title') ?? ''
    expect(title.length).toBeLessThanOrEqual(200)
    expect(title.endsWith('…')).toBe(true)
    expect(title.length).toBeGreaterThan(20)
  })
})

describe('lookup column', () => {
  function guessingSource(): SchemaDataSource & { calls: number } {
    const source = {
      id: 'dataset:suppliers',
      label: 'Suppliers',
      calls: 0,
      async listColumns() {
        return [
          { name: 'code', type: 'string' as const, key: true },
          { name: 'internal_id', type: 'string' as const },
          { name: 'name', type: 'string' as const },
        ]
      },
      async search() {
        return { rows: [] }
      },
      async getByKey(keys: Array<string | number>) {
        source.calls += 1
        return keys.map((key) => ({ key, values: { internal_id: '77', name: 'Acme' } }))
      },
    }
    return source
  }

  const lookupProps = grid({
    rows: [{ id: '1', supplier: 'acme' }],
    layout: {
      schemaVersion: 1,
      kind: 'grid',
      id: 'probe',
      rowKey: '/id',
      columns: [{ id: 'c_sup', pointer: '/supplier', label: 'Supplier', display: 'lookup' }],
    },
  })

  it('lookup without a label column is not configured', () => {
    const view = presentCell(
      { supplier: 'acme' },
      column({
        pointer: '/supplier',
        display: 'lookup',
        lookup: { source: 'dataset:suppliers', valueColumn: 'code' },
      }),
    )
    expect(view).toMatchObject({ kind: 'lookup', state: 'unconfigured', text: 'Lookup not configured' })
    const source = guessingSource()
    render(<SchemaGrid {...lookupProps} dataSources={[source]} />)
    expect(screen.getByText('Lookup not configured')).toBeTruthy()
    expect(screen.queryByText('77')).toBeNull()
    expect(screen.queryByText('Acme')).toBeNull()
    expect(screen.queryByText('acme')).toBeNull()
    function Direct() {
      const text = useLookupText(
        [column({ pointer: '/supplier', display: 'lookup', lookup: { source: 'dataset:suppliers', valueColumn: 'code' } })],
        [source],
      )('/supplier', 'acme')
      return <span>{text === LOOKUP_UNCONFIGURED ? 'hook-unconfigured' : 'hook-other'}</span>
    }
    render(<Direct />)
    expect(screen.getByText('hook-unconfigured')).toBeTruthy()
    expect(source.calls).toBe(0)
  })

  it('lookup with no data source is not configured', () => {
    render(<SchemaGrid {...lookupProps} />)
    expect(screen.getByText('Lookup not configured')).toBeTruthy()
    expect(screen.queryByText('acme')).toBeNull()
  })

  it('lookup with an unmatched source is not configured', () => {
    const source = guessingSource()
    source.id = 'dataset:other'
    render(<SchemaGrid {...lookupProps} dataSources={[source]} />)
    expect(screen.getByText('Lookup not configured')).toBeTruthy()
    expect(screen.queryByText('Acme')).toBeNull()
    expect(source.calls).toBe(0)
  })
})

function labelledColumn(): ColumnModel {
  return column({
    pointer: '/supplier',
    display: 'lookup',
    lookup: { source: 'dataset:suppliers', valueColumn: 'code', labelColumn: 'name' },
  })
}

describe('lookup hook', () => {
  function HookProbe({
    source,
    sources,
  }: {
    source?: SchemaDataSource
    sources?: readonly SchemaDataSource[]
  }) {
    const list = useState(() => sources ?? (source ? [source] : []))[0]
    const text = useLookupText([labelledColumn()], list)('/supplier', 'acme')
    const shown =
      text === undefined
        ? 'loading'
        : text === LOOKUP_UNCONFIGURED
          ? 'Lookup not configured'
          : text === LOOKUP_FAILED
            ? "Couldn't load the label"
            : text === null
              ? 'missing'
              : String(text)
    return <span>{shown}</span>
  }

  it('configured lookup with no data source is not configured', () => {
    function Bare() {
      const text = useLookupText([labelledColumn()], undefined)('/supplier', 'acme')
      return <span>{text === LOOKUP_UNCONFIGURED ? 'Lookup not configured' : 'other'}</span>
    }
    render(<Bare />)
    expect(screen.getByText('Lookup not configured')).toBeTruthy()
  })

  it('configured lookup with an unmatched source is not configured', () => {
    render(
      <HookProbe
        source={{
          id: 'dataset:other',
          label: 'Other',
          async listColumns() {
            return []
          },
          async search() {
            return { rows: [] }
          },
          async getByKey() {
            return []
          },
        }}
      />,
    )
    expect(screen.getByText('Lookup not configured')).toBeTruthy()
  })

  it('shows not found only for a real miss', async () => {
    const view = presentCell({ supplier: 'acme' }, labelledColumn(), { lookupText: () => null })
    expect(view).toMatchObject({ kind: 'lookup', state: 'missing', text: 'acme' })
    render(
      <HookProbe
        source={{
          id: 'dataset:suppliers',
          label: 'Suppliers',
          async listColumns() {
            return []
          },
          async search() {
            return { rows: [] }
          },
          async getByKey() {
            return []
          },
        }}
      />,
    )
    expect(await screen.findByText('missing')).toBeTruthy()
  })

  it('shows a lookup error instead of not found', async () => {
    const view = presentCell({ supplier: 'acme' }, labelledColumn(), { lookupText: () => LOOKUP_FAILED })
    expect(view).toMatchObject({ kind: 'lookup', state: 'error', text: 'acme' })
    render(
      <HookProbe
        source={{
          id: 'dataset:suppliers',
          label: 'Suppliers',
          async listColumns() {
            return []
          },
          async search() {
            return { rows: [] }
          },
          async getByKey() {
            throw new Error('down')
          },
        }}
      />,
    )
    expect(await screen.findByText("Couldn't load the label")).toBeTruthy()
  })

  it('does not keep a failed lookup forever', async () => {
    let calls = 0
    render(
      <HookProbe
        source={{
          id: 'dataset:suppliers',
          label: 'Suppliers',
          async listColumns() {
            return []
          },
          async search() {
            return { rows: [] }
          },
          async getByKey(keys) {
            calls += 1
            if (calls === 1) throw new Error('down')
            return keys.map((key) => ({ key, values: { name: 'Acme' } }))
          },
        }}
      />,
    )
    expect(await screen.findByText('Acme')).toBeTruthy()
  })

  it('lookup in flight is requested once', async () => {
    let calls = 0
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const source: SchemaDataSource = {
      id: 'dataset:suppliers',
      label: 'Suppliers',
      async listColumns() {
        return []
      },
      async search() {
        return { rows: [] }
      },
      async getByKey(keys) {
        calls += 1
        await gate
        return keys.map((key) => ({ key, values: { name: 'Acme' } }))
      },
    }
    const view = render(<HookProbe source={source} />)
    expect(await screen.findByText('loading')).toBeTruthy()
    await vi.waitFor(() => expect(calls).toBe(1))
    view.rerender(<HookProbe source={source} />)
    await Promise.resolve()
    expect(calls).toBe(1)
    release()
    expect(await screen.findByText('Acme')).toBeTruthy()
  })
})

describe('presentation cache keys', () => {
  const row = { amount: '10.50', code: 'EUR', tag: 'open', score: 0.8, left: 'one', right: 'two', $status: 'A' }

  it('view cache includes currencyPointer', () => {
    const withPointer = column({ pointer: '/amount', display: 'currency', currency: 'USD', currencyPointer: '/code', decimal: MONEY })
    const without = column({ pointer: '/amount', display: 'currency', currency: 'USD', decimal: MONEY })
    const first = presentCell(row, withPointer, { locale: 'en-GB' })
    const second = presentCell(row, without, { locale: 'en-GB' })
    expect(first).not.toEqual(second)
  })

  it('view cache includes decimals', () => {
    const plain = { ...row, amount: 10.5 }
    const coarse = column({ pointer: '/amount', display: 'number', decimals: 0 })
    const fine = column({ pointer: '/amount', display: 'number', decimals: 2 })
    expect(presentCell(plain, coarse)).not.toEqual(presentCell(plain, fine))
  })

  it('view cache includes tagFallback', () => {
    const auto = column({ pointer: '/tag', display: 'tag', tagFallback: 'auto' })
    const neutral = column({ pointer: '/tag', display: 'tag', tagFallback: 'neutral' })
    expect(presentCell(row, auto)).not.toEqual(presentCell(row, neutral))
  })

  it('view cache includes thresholds.mid', () => {
    const high = column({ pointer: '/score', display: 'confidence', thresholds: { low: 0.5, mid: 0.7 } })
    const mid = column({ pointer: '/score', display: 'confidence', thresholds: { low: 0.5, mid: 0.9 } })
    expect(presentCell(row, high)).not.toEqual(presentCell(row, mid))
  })

  it('view cache includes toneFor', () => {
    const model = column({ pointer: '/tag', display: 'tag', tagFallback: 'neutral' })
    const red = presentCell(row, model, { toneFor: () => 'red' })
    const green = presentCell(row, model, { toneFor: () => 'green' })
    expect(red).not.toEqual(green)
  })

  it('view cache includes resolveVirtual', () => {
    const model = column({ pointer: '$status', display: 'text', kind: 'virtual' })
    const first = presentCell(row, model, { resolveVirtual: () => 'A' })
    const second = presentCell(row, model, { resolveVirtual: () => 'B' })
    expect(first).not.toEqual(second)
  })

  it('view cache includes pointer', () => {
    const left = column({ id: 'c', pointer: '/left', display: 'text' })
    const right = column({ id: 'c', pointer: '/right', display: 'text' })
    expect(presentCell(row, left)).not.toEqual(presentCell(row, right))
  })

  it('sort cache includes resolveVirtual', () => {
    const model = column({ pointer: '$status', display: 'text', kind: 'virtual' })
    expect(cachedSortValue(row, model, () => 1)).not.toBe(cachedSortValue(row, model, () => 2))
  })
})

describe('money and counts', () => {
  it('money that is a JSON number is an error', () => {
    render(
      <SchemaGrid
        {...grid({
          rows: [{ id: '1', amount: 5 }],
          layout: {
            schemaVersion: 1,
            kind: 'grid',
            id: 'probe',
            rowKey: '/id',
            columns: [{ id: 'c_amt', pointer: '/amount', label: 'Amount', display: 'currency', currency: 'EUR' }],
          },
        })}
      />,
    )
    expect(screen.getByText('Amount is not a decimal string')).toBeTruthy()
    expect(screen.queryByText(/€|EUR/)).toBeNull()
  })

  it('currency pointer value missing is an error', () => {
    render(
      <SchemaGrid
        {...grid({
          rows: [{ id: '1', priced: '12.00' }],
          layout: {
            schemaVersion: 1,
            kind: 'grid',
            id: 'probe',
            rowKey: '/id',
            columns: [{ id: 'c_price', pointer: '/priced', label: 'Priced', display: 'currency' }],
          },
        })}
      />,
    )
    expect(screen.getByText('Missing currency code')).toBeTruthy()
    expect(screen.queryByText('Invalid currency code')).toBeNull()
  })

  it('model currency must be a 3 letter code', () => {
    const view = presentCell({ amount: '5.00' }, column({ pointer: '/amount', display: 'currency', currency: 'usd', decimal: MONEY }), { locale: 'en-GB' })
    expect(view).toMatchObject({ kind: 'invalid', text: 'Invalid currency code' })
  })

  it('count rejects inherited properties', () => {
    const child = Object.create({ items: [1, 2] })
    expect(countAt({ bag: [child] }, '/bag/*/items')).toBe(0)
  })

  it('whitespace tag values render an empty cell', () => {
    const view = presentCell({ tag: '   ' }, column({ pointer: '/tag', display: 'tag' }))
    expect(view.kind).toBe('empty')
  })
})

describe('row key shape', () => {
  it('rejects a NaN row key', () => {
    render(<SchemaGrid {...grid({ rows: [{ id: Number.NaN, name: 'Alpha' }] })} />)
    expect(screen.getByRole('alert').textContent).toContain('has no value for rowKey /id')
    expect(screen.queryByRole('grid')).toBeNull()
  })

  it('rejects an object row key', () => {
    render(<SchemaGrid {...grid({ rows: [{ id: { bad: true }, name: 'Alpha' }] })} />)
    expect(screen.getByRole('alert').textContent).toContain('has no value for rowKey /id')
    expect(screen.queryByText('[object Object]')).toBeNull()
    expect(screen.queryByRole('grid')).toBeNull()
  })

  it('accepts a numeric row key', () => {
    render(<SchemaGrid {...grid({ rows: [{ id: 7, name: 'Alpha' }] })} />)
    expect(screen.getByRole('grid')).toBeTruthy()
    expect(screen.getByText('Alpha')).toBeTruthy()
  })

  it('row key errors stop after 8 messages', () => {
    const rows = Array.from({ length: 10 }, () => ({ name: 'Alpha' }))
    render(<SchemaGrid {...grid({ rows })} />)
    const alert = screen.getByRole('alert')
    expect(alert.querySelectorAll('p')).toHaveLength(9)
    expect(alert.textContent).toContain('2 more row key errors')
  })
})

describe('card title and help focus', () => {
  it('pinned column wins the card title', () => {
    mockViewport(390)
    render(
      <SchemaGrid
        {...grid({
          dataSchema: {
            ...schema,
            properties: { ...schema.properties, po: { type: 'string', title: 'PO' } },
          },
          rows: [{ id: '1', name: 'Alpha', po: 'PO-1' }],
          layout: {
            schemaVersion: 1,
            kind: 'grid',
            id: 'probe',
            rowKey: '/id',
            columns: [
              { id: 'c_name', pointer: '/name', label: 'Name', display: 'text' },
              { id: 'c_po', pointer: '/po', label: 'PO', display: 'text', pin: 'left' },
            ],
          },
        })}
      />,
    )
    expect(document.querySelector('.lmtq-grid-card-title')?.textContent).toContain('PO-1')
    expect(document.querySelector('.lmtq-grid-card-fields')?.textContent).toContain('PO-1')
  })

  it('uses the first text column when nothing is pinned', () => {
    mockViewport(390)
    render(
      <SchemaGrid
        {...grid({
          rows: [{ id: '1', amount: '4.00', name: 'Alpha' }],
          layout: {
            schemaVersion: 1,
            kind: 'grid',
            id: 'probe',
            rowKey: '/id',
            columns: [
              { id: 'c_amt', pointer: '/amount', label: 'Amount', display: 'number' },
              { id: 'c_name', pointer: '/name', label: 'Name', display: 'text' },
            ],
          },
        })}
      />,
    )
    expect(document.querySelector('.lmtq-grid-card-title')?.textContent).toContain('Alpha')
    expect(document.querySelector('.lmtq-grid-card-fields')?.textContent).toContain('Alpha')
  })

  it('geometry re-applies when the signature changes', () => {
    const { rerender } = render(<PaintTh geometry={{ width: 110, left: 0 }}>PO</PaintTh>)
    const header = document.querySelector('th')
    expect(header?.style.width).toBe('110px')
    expect(header?.style.left).toBe('0px')
    rerender(<PaintTh geometry={{ width: 118, left: 40 }}>PO</PaintTh>)
    expect(header?.style.width).toBe('118px')
    expect(header?.style.left).toBe('40px')
  })

  it('help dialog returns focus to the trigger', async () => {
    const user = userEvent.setup()
    render(<SchemaGrid {...queueProps} hasMore={false} />)
    const help = screen.getByRole('button', { name: 'Keyboard help' })
    await user.click(help)
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(help).toHaveFocus()
  })
})
