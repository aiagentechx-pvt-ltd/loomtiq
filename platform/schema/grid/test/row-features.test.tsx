// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SchemaGrid, type SchemaGridProps, type RowResult } from '../src/index.js'
import { hostPlainText } from '../src/host-text.js'
import { mockGridScrollport, mockViewport } from './dom.js'

const hostile = '<img src=x onerror=alert(1)>'

const schema = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  'x-loomtiq': { version: 1 },
  type: 'object',
  additionalProperties: false,
  properties: {
    id: { type: 'string' },
    title: { type: 'string', title: 'Title' },
  },
}

const rows = [
  { id: 'r0', title: 'Alpha' },
  { id: 'r1', title: 'Beta' },
]

function layout(columns: Record<string, unknown>[]) {
  return { schemaVersion: 1, kind: 'grid', id: 'rows', rowKey: '/id', columns }
}

const titleColumn = { id: 'c_title', pointer: '/title', label: 'Title' }

function rowActions(row: Record<string, unknown>) {
  const blocked = row.title === 'Beta'
  return [
    blocked
      ? { id: 'approve', label: hostile, tone: 'accent' as const, disabled: true, reason: hostile }
      : { id: 'approve', label: 'Approve', tone: 'accent' as const },
    { id: 'reject', label: 'Reject', tone: 'danger' as const, confirm: hostile },
  ]
}

function props(extra: Partial<SchemaGridProps> = {}): SchemaGridProps {
  return {
    dataSchema: schema,
    label: 'Row features',
    rows,
    layout: layout([titleColumn]),
    ...extra,
  }
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('per-row actions', () => {
  it('host action text is plain text', async () => {
    expect(hostPlainText({ bad: hostile })).toBe('')
    expect(hostPlainText(hostile)).toBe(hostile)
    const seen: string[] = []
    function Harness() {
      const [results, setResults] = useState<RowResult[]>([])
      return (
        <SchemaGrid
          {...props({
            rowActions,
            onRowAction: ({ id, rowId }) => {
              seen.push(`${id}:${rowId}`)
              if (id === 'reject') setResults([{ id: rowId, ok: false, error: 'Rejected by host' }])
            },
            rowResults: results,
          })}
        />
      )
    }
    const view = render(<Harness />)
    const disabled = screen.getByRole('button', { name: hostile })
    expect(disabled.getAttribute('aria-disabled')).toBe('true')
    expect(disabled.getAttribute('title')).toBe(hostile)
    const described = disabled.getAttribute('aria-describedby')
    expect(described).toBeTruthy()
    expect(document.getElementById(described ?? '')?.textContent).toBe(hostile)
    fireEvent.click(disabled)
    expect(seen).toEqual([])
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
    expect(seen).toEqual(['approve:r0'])
    fireEvent.click(screen.getAllByRole('button', { name: 'Reject' }).slice(0, 1)[0] as HTMLElement)
    const dialog = screen.getByRole('alertdialog')
    expect(dialog.textContent).toContain(hostile)
    expect(view.container.querySelector('img, script')).toBeNull()
    const hostText = disabled.querySelector('.lmtq-grid-host-text')
    expect(hostText?.childNodes[0]?.nodeType).toBe(Node.TEXT_NODE)
    expect(hostText?.textContent).toBe(hostile)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(seen).toEqual(['approve:r0'])
    fireEvent.click(screen.getAllByRole('button', { name: 'Reject' }).slice(0, 1)[0] as HTMLElement)
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Reject' }))
    expect(seen).toEqual(['approve:r0', 'reject:r0'])
    const alpha = screen.getByRole('row', { name: /Alpha/ })
    const beta = screen.getByRole('row', { name: /Beta/ })
    expect(alpha.textContent).toContain('Rejected by host')
    expect(beta.textContent).not.toContain('Rejected by host')
  })

  it('places the actions column from the layout and can hide it', () => {
    const plain = render(<SchemaGrid {...props()} />)
    expect(plain.container.textContent).not.toContain('Actions')
    plain.unmount()

    render(<SchemaGrid {...props({ rowActions })} />)
    const labels = screen.getAllByRole('columnheader').map((cell) => cell.textContent?.trim() ?? '')
    expect(labels.indexOf('Actions')).toBeGreaterThan(labels.indexOf('Title'))
    fireEvent.click(screen.getByRole('button', { name: 'Columns' }))
    expect((screen.getByRole('checkbox', { name: 'Actions' }) as HTMLInputElement).checked).toBe(true)
    cleanup()

    render(
      <SchemaGrid
        {...props({
          rowActions,
          layout: layout([{ id: 'c_actions', pointer: '$actions', label: 'Actions', hidden: true }, titleColumn]),
        })}
      />,
    )
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Columns' }))
    expect((screen.getByRole('checkbox', { name: 'Actions' }) as HTMLInputElement).checked).toBe(false)
    cleanup()

    render(
      <SchemaGrid
        {...props({
          rowActions,
          layout: layout([{ id: 'c_actions', pointer: '$actions', label: 'Actions' }, titleColumn]),
        })}
      />,
    )
    const placed = screen.getAllByRole('columnheader').map((cell) => cell.textContent?.trim() ?? '')
    expect(placed.indexOf('Actions')).toBeLessThan(placed.indexOf('Title'))
    expect(screen.getByRole('button', { name: 'Approve' })).toBeTruthy()
  })

  it('a focuses the active row actions', async () => {
    const user = userEvent.setup()
    render(<SchemaGrid {...props({ rowActions })} />)
    document.querySelector<HTMLElement>('[data-lmtq-active="true"]')?.focus()
    await user.keyboard('a')
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Approve' }))
  })

  it('opens a menu of row actions when the grid is narrow', async () => {
    mockViewport(390)
    const onRowAction = vi.fn()
    render(<SchemaGrid {...props({ rowActions, onRowAction })} />)
    fireEvent.click(screen.getByRole('button', { name: 'Actions for row r0' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Approve' }))
    expect(onRowAction).toHaveBeenCalledWith({ id: 'approve', rowId: 'r0' })
  })
})

describe('bulk confirm and retry', () => {
  it('a non-destructive bulk action runs without a confirm and a danger action still confirms', () => {
    const onAction = vi.fn()
    const note = render(
      <SchemaGrid
        {...props({
          selectedIds: ['r0'],
          bulkActions: [{ id: 'note', label: 'Note', tone: 'neutral', confirm: false }],
          onAction,
        })}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Note' }))
    expect(onAction).toHaveBeenCalledWith({ id: 'note', ids: ['r0'] })
    expect(screen.queryByRole('alertdialog')).toBeNull()
    note.unmount()
    onAction.mockClear()
    render(
      <SchemaGrid
        {...props({
          selectedIds: ['r0'],
          bulkActions: [{ id: 'drop', label: 'Drop', tone: 'danger', confirm: false }],
          onAction,
        })}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Drop' }))
    expect(onAction).not.toHaveBeenCalled()
    expect(screen.getByRole('alertdialog').textContent).toContain('Drop')
  })

  it('a disabled bulk action shows why and retry runs only the chosen rows', () => {
    const calls: { id: string; ids: string[]; retry?: string }[] = []
    function Harness() {
      const [results, setResults] = useState<RowResult[]>([])
      return (
        <SchemaGrid
          {...props({
            rows: [
              { id: 'a', title: 'A' },
              { id: 'b', title: 'B' },
              { id: 'c', title: 'C' },
            ],
            selectedIds: ['a'],
            bulkActions: (ids) => [
              {
                id: 'ship',
                label: 'Ship',
                tone: 'neutral',
                confirm: false,
                disabled: ids.length < 2,
                reason: ids.length < 2 ? 'Pick two' : undefined,
              },
            ],
            onAction: ({ id, ids, retry }) => {
              calls.push({ id, ids, ...(retry ? { retry } : {}) })
              if (!retry) setResults([{ id: 'a', ok: false, error: 'nope' }, { id: 'b', ok: true }])
            },
            rowResults: results,
          })}
        />
      )
    }
    const { rerender } = render(<Harness />)
    const blocked = screen.getByRole('button', { name: 'Ship' })
    expect(blocked.getAttribute('title')).toBe('Pick two')
    expect(document.getElementById(blocked.getAttribute('aria-describedby') ?? '')?.textContent).toBe('Pick two')
    fireEvent.click(blocked)
    expect(calls).toEqual([])
    rerender(<Harness />)
    cleanup()
    function Run() {
      const [results, setResults] = useState<RowResult[]>([])
      const [selected, setSelected] = useState(['a', 'b', 'c'])
      return (
        <SchemaGrid
          {...props({
            rows: [
              { id: 'a', title: 'A' },
              { id: 'b', title: 'B' },
              { id: 'c', title: 'C' },
            ],
            selectedIds: selected,
            onSelectionChange: setSelected,
            bulkActions: [{ id: 'ship', label: 'Ship', tone: 'neutral', confirm: false, retry: true }],
            onAction: ({ id, ids, retry }) => {
              calls.push({ id, ids, ...(retry ? { retry } : {}) })
              if (!retry) {
                setResults([
                  { id: 'a', ok: false, error: 'nope' },
                  { id: 'b', ok: true },
                ])
                setSelected(['a', 'c'])
              }
            },
            rowResults: results,
          })}
        />
      )
    }
    render(<Run />)
    fireEvent.click(screen.getByRole('button', { name: 'Ship' }))
    fireEvent.click(screen.getByRole('button', { name: 'Retry failed' }))
    fireEvent.click(screen.getByRole('button', { name: 'Retry remaining' }))
    expect(calls).toEqual([
      { id: 'ship', ids: ['a', 'b', 'c'] },
      { id: 'ship', ids: ['a'], retry: 'failed' },
      { id: 'ship', ids: ['a', 'c'], retry: 'remaining' },
    ])
  })

  it('a danger retry confirms before it runs', () => {
    const calls: { id: string; ids: string[]; retry?: string }[] = []
    function OptOut() {
      const [results, setResults] = useState<RowResult[]>([])
      return (
        <SchemaGrid
          {...props({
            rows: [{ id: 'a', title: 'A' }],
            selectedIds: ['a'],
            bulkActions: [{ id: 'ship', label: 'Ship', tone: 'neutral', confirm: false }],
            onAction: () => setResults([{ id: 'a', ok: false, error: 'nope' }]),
            rowResults: results,
          })}
        />
      )
    }
    const optedOut = render(<OptOut />)
    fireEvent.click(screen.getByRole('button', { name: 'Ship' }))
    expect(screen.queryByRole('button', { name: 'Retry failed' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Retry remaining' })).toBeNull()
    optedOut.unmount()

    function Danger() {
      const [results, setResults] = useState<RowResult[]>([])
      const [blocked, setBlocked] = useState(false)
      return (
        <>
          <button type="button" onClick={() => setBlocked(true)}>
            Block failed retry
          </button>
          <SchemaGrid
            {...props({
              rows: [
                { id: 'a', title: 'A' },
                { id: 'b', title: 'B' },
              ],
              selectedIds: ['a', 'b'],
              bulkActions: (ids) => [
                {
                  id: 'drop',
                  label: 'Drop',
                  tone: 'danger',
                  confirm: 'Drop these rows?',
                  retry: true,
                  disabled: blocked || ids.length === 0,
                },
              ],
              onAction: ({ id, ids, retry }) => {
                calls.push({ id, ids, ...(retry ? { retry } : {}) })
                if (!retry) {
                  setResults([
                    { id: 'a', ok: false, error: 'nope' },
                    { id: 'b', ok: true },
                  ])
                }
              },
              rowResults: results,
            })}
          />
        </>
      )
    }
    render(<Danger />)
    fireEvent.click(screen.getByRole('button', { name: 'Drop' }))
    expect(calls).toEqual([])
    expect(screen.getByRole('alertdialog').textContent).toContain('Drop these rows?')
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancel' }))
    expect(calls).toEqual([])
    fireEvent.click(screen.getByRole('button', { name: 'Drop' }))
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Drop 2 items' }))
    expect(calls).toEqual([{ id: 'drop', ids: ['a', 'b'] }])
    fireEvent.click(screen.getByRole('button', { name: 'Retry failed' }))
    expect(calls).toEqual([{ id: 'drop', ids: ['a', 'b'] }])
    const dialog = screen.getByRole('alertdialog')
    expect(dialog.textContent).toContain('Drop these rows?')
    expect(dialog.textContent).toContain('Drop 1 item')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Drop 1 item' }))
    expect(calls).toEqual([
      { id: 'drop', ids: ['a', 'b'] },
      { id: 'drop', ids: ['a'], retry: 'failed' },
    ])
    fireEvent.click(screen.getByRole('button', { name: 'Block failed retry' }))
    expect(screen.queryByRole('button', { name: 'Retry failed' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Retry remaining' })).toBeNull()
  })
})

describe('host cell renderers', () => {
  it('paints a host display, sorts and searches through textOf, and keeps the missing-painter message', () => {
    const dataSchema = {
      ...schema,
      properties: { ...schema.properties, state: { type: 'string', title: 'State' } },
    }
    const gridRows = [
      { id: 'r0', title: 'Alpha', state: 'x' },
      { id: 'r1', title: 'Beta', state: 'y' },
    ]
    const gridLayout = layout([
      titleColumn,
      { id: 'c_state', pointer: '/state', label: 'State', display: 'pill', sortable: true },
    ])
    const paint = (cell: { value: unknown }) => <span>Chip {String(cell.value)}</span>
    paint.textOf = (value: unknown) => (value === 'x' ? 'ready now' : 'waiting')
    const missing = render(<SchemaGrid {...props({ dataSchema, layout: gridLayout, rows: gridRows, displays: ['pill'] })} />)
    expect(missing.container.textContent).toContain('display pill not available')
    missing.unmount()

    render(
      <SchemaGrid
        {...props({
          dataSchema,
          layout: gridLayout,
          rows: gridRows,
          displays: ['pill'],
          cellRenderers: { pill: paint },
        })}
      />,
    )
    expect(screen.getByText('Chip x')).toBeTruthy()
    expect(screen.queryByText(/not available/)).toBeNull()
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search loaded rows' }), { target: { value: 'ready now' } })
    expect(screen.getByText('Alpha')).toBeTruthy()
    expect(screen.queryByText('Beta')).toBeNull()
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search loaded rows' }), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: /State/ }))
    const body = [...document.querySelectorAll('tbody .lmtq-grid-row')].map((row) => row.textContent ?? '')
    expect(body[0]).toContain('Alpha')
    expect(body[1]).toContain('Beta')
  })
})

describe('search and count', () => {
  it('#159 TC1 a search uses the text of the current cell renderers', () => {
    const chipReading = (text: string) => Object.assign(() => <span>Chip</span>, { textOf: () => text })
    const gridProps = props({ layout: layout([{ ...titleColumn, display: 'pill' }]), displays: ['pill'] })
    const view = render(<SchemaGrid {...gridProps} cellRenderers={{ pill: chipReading('waiting') }} />)
    const search = screen.getByRole('searchbox', { name: 'Search loaded rows' })
    fireEvent.change(search, { target: { value: 'ready' } })
    expect(screen.getByText(/No rows match filters/)).toBeTruthy()
    view.rerender(<SchemaGrid {...gridProps} cellRenderers={{ pill: chipReading('ready now') }} />)
    fireEvent.change(search, { target: { value: 'ready now' } })
    expect(screen.getAllByText('Chip')).toHaveLength(2)
  })

  it('can hide search and the count, or emit a host search without filtering', () => {
    const hidden = render(<SchemaGrid {...props({ features: { search: false } })} />)
    expect(screen.queryByRole('searchbox')).toBeNull()
    hidden.unmount()

    const onQueryChange = vi.fn()
    render(<SchemaGrid {...props({ features: { search: 'host' }, onQueryChange })} />)
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search' }), { target: { value: 'zzz' } })
    expect(screen.getByText('Alpha')).toBeTruthy()
    expect(screen.getByText('Beta')).toBeTruthy()
    const query = onQueryChange.mock.calls.at(-1)?.[0] as { q?: string }
    expect(query.q).toBe('zzz')
    cleanup()

    render(<SchemaGrid {...props({ mode: 'server', features: { count: false } })} />)
    expect(screen.queryByText('The host did not provide a row count')).toBeNull()
    expect(screen.getByRole('searchbox', { name: 'Search loaded rows' })).toBeTruthy()
  })
})

describe('expandable detail rows', () => {
  it('expands and collapses from the mouse, the keyboard, and the host', async () => {
    const user = userEvent.setup()
    const { unmount } = render(
      <SchemaGrid {...props({ renderRowDetail: (_row, id) => <p>Detail {id}</p> })} />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Expand row r0' }))
    expect(screen.getByRole('button', { name: 'Collapse row r0' }).getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByText('Detail r0').closest('tr')?.className).toContain('lmtq-grid-detail')
    fireEvent.click(screen.getByRole('button', { name: 'Collapse row r0' }))
    expect(screen.queryByText('Detail r0')).toBeNull()
    document.querySelector<HTMLElement>('[data-lmtq-active="true"]')?.focus()
    await user.keyboard('{ArrowRight}')
    expect(screen.getByText('Detail r0')).toBeTruthy()
    await user.keyboard('{ArrowLeft}')
    expect(screen.queryByText('Detail r0')).toBeNull()
    unmount()

    const onExpandedChange = vi.fn()
    render(
      <SchemaGrid
        {...props({
          renderRowDetail: (_row, id) => <p>Detail {id}</p>,
          expandedIds: ['r1'],
          onExpandedChange,
        })}
      />,
    )
    expect(screen.getByText('Detail r1')).toBeTruthy()
    expect(screen.queryByText('Detail r0')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Expand row r0' }))
    expect(onExpandedChange).toHaveBeenCalledWith(['r1', 'r0'])
    expect(screen.queryByText('Detail r0')).toBeNull()
  })

  it('keeps a measured detail row virtualized at 1000 rows', () => {
    mockGridScrollport()
    const many = Array.from({ length: 1000 }, (_, index) => ({ id: `r${index}`, title: `Row ${index}` }))
    render(
      <SchemaGrid
        {...props({
          rows: many,
          renderRowDetail: () => <div>Line items</div>,
        })}
      />,
    )
    const before = document.querySelectorAll('tbody .lmtq-grid-row').length
    expect(before).toBeGreaterThan(0)
    expect(before).toBeLessThan(80)
    fireEvent.click(screen.getByRole('button', { name: 'Expand row r0' }))
    const detail = document.querySelector('tr.lmtq-grid-detail')
    expect(detail?.textContent).toContain('Line items')
    expect(detail?.parentElement?.querySelector('.lmtq-grid-row')).toBeTruthy()
    expect(document.querySelectorAll('tbody .lmtq-grid-row').length).toBeLessThan(80)
    expect(screen.queryByText('Row 999')).toBeNull()
  })
})
