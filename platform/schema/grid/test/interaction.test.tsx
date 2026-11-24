// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SchemaGrid, type RowResult, type SchemaGridProps } from '../src/index.js'
import { mockViewport } from './dom.js'

const schema = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  'x-loomtiq': { version: 1 },
  type: 'object',
  additionalProperties: false,
  properties: {
    id: { type: 'string' },
    line: { type: 'string', title: 'Line' },
    grade: { type: 'string', title: 'Grade' },
    yarn: {
      type: 'string',
      title: 'Yarn cost',
      pattern: '^-?(0|[1-9][0-9]*)(\\.[0-9]{1,2})?$',
      'x-loomtiq': { type: 'money', currency: 'USD', scale: 2 },
    },
  },
}

const batch = [
  { id: 'f1', line: 'North', grade: 'Standard', yarn: '1200.50' },
  { id: 'f2', line: 'South', grade: 'Widget', yarn: '80.00' },
  { id: 'f3', line: 'East', grade: 'Standard', yarn: '15400.25' },
]

const columns = [
  { id: 'c_sel', pointer: '$select' },
  { id: 'c_line', pointer: '/line', label: 'Line', width: 120, sortable: true, filterable: true },
  { id: 'c_grade', pointer: '/grade', label: 'Grade', width: 120, filterable: true },
  { id: 'c_yarn', pointer: '/yarn', label: 'Yarn cost', width: 140, sortable: true },
]

function props(extra: Partial<SchemaGridProps> = {}): SchemaGridProps {
  return {
    dataSchema: schema,
    label: 'Batches',
    locale: 'en-GB',
    virtualColumns: ['$select'],
    rows: batch,
    layout: { schemaVersion: 1, kind: 'grid', id: 'batches', rowKey: '/id', columns },
    ...extra,
  }
}

function activeCell(): HTMLElement {
  const cell = document.querySelector<HTMLElement>('[data-lmtq-active="true"]')
  if (!cell) throw new Error('No active cell')
  return cell
}

function activeRowText(): string {
  return activeCell().closest('tr')?.textContent ?? ''
}

function activeColumnIndex(): number {
  const cell = activeCell()
  return [...(cell.parentElement?.children ?? [])].indexOf(cell)
}

function bodyText(): string[] {
  return [...document.querySelectorAll('tbody .lmtq-grid-row')].map((row) => row.textContent ?? '')
}

function headerLabels(): string[] {
  return [...document.querySelectorAll('thead tr:first-child th')].map((cell) => cell.textContent?.replace(/ sortable| ↑| ↓/g, '').trim() ?? '')
}

function shedOrder(): string[] {
  return bodyText().map((row) => /North|South|East/.exec(row)?.[0] ?? '')
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('keyboard navigation', () => {
  it('moves between rows and columns, opens and selects the active row, and opens help and search', async () => {
    const user = userEvent.setup()
    const onRowOpen = vi.fn()
    const onSelectionChange = vi.fn()
    render(<SchemaGrid {...props({ onRowOpen, onSelectionChange })} />)
    expect(onSelectionChange).toHaveBeenLastCalledWith([])
    activeCell().focus()
    await user.keyboard('{End}')
    expect(activeRowText()).toContain('East')
    await user.keyboard('k')
    expect(activeRowText()).toContain('South')
    await user.keyboard('{ArrowUp}{ArrowUp}')
    expect(activeRowText()).toContain('North')
    await user.keyboard('{End}{Home}')
    expect(activeRowText()).toContain('North')
    await user.keyboard('{ArrowRight}{ArrowRight}')
    expect(activeColumnIndex()).toBe(2)
    await user.keyboard('{ArrowRight}{ArrowRight}{ArrowRight}')
    expect(activeColumnIndex()).toBe(3)
    await user.keyboard('{ArrowLeft}')
    expect(activeColumnIndex()).toBe(2)

    await user.keyboard('j{Enter}')
    expect(onRowOpen).toHaveBeenCalledWith(batch[1], 'f2')
    await user.keyboard(' ')
    expect(onSelectionChange).toHaveBeenLastCalledWith(['f2'])
    expect(screen.getByRole('status')).toHaveTextContent('1 selected in the loaded rows')

    await user.keyboard('?')
    expect(screen.getByRole('dialog', { name: 'Keyboard' })).toBeTruthy()
    fireEvent.keyDown(screen.getByRole('button', { name: 'Close' }), { key: 'End' })
    expect(activeRowText()).toContain('South')
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()

    activeCell().focus()
    await user.keyboard('/')
    expect(screen.getByRole('searchbox', { name: 'Search loaded rows' })).toHaveFocus()
  })

  it('does nothing for row keys when no row matches, and keeps / when search is hidden', async () => {
    const user = userEvent.setup()
    const onRowOpen = vi.fn()
    const hidden = render(<SchemaGrid {...props({ features: { search: false } })} />)
    activeCell().focus()
    await user.keyboard('/')
    expect(activeCell()).toHaveFocus()
    hidden.unmount()

    render(<SchemaGrid {...props({ onRowOpen })} />)
    await user.type(screen.getByRole('searchbox', { name: 'Search loaded rows' }), 'nothing like this')
    expect(screen.getByText('No rows match filters')).toBeTruthy()
    const frame = document.querySelector<HTMLElement>('.lmtq-grid-frame')
    if (!frame) throw new Error('No grid frame')
    fireEvent.keyDown(frame, { key: 'Enter' })
    fireEvent.keyDown(frame, { key: ' ' })
    expect(onRowOpen).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(bodyText()).toHaveLength(3)
  })

  it('Escape in a column filter clears only that filter and keeps the search', async () => {
    const user = userEvent.setup()
    render(<SchemaGrid {...props()} />)
    const search = screen.getByRole('searchbox', { name: 'Search loaded rows' })
    await user.type(search, 'standard')
    const line = screen.getByRole('textbox', { name: 'Filter Line' })
    await user.type(line, 'east')
    expect(bodyText()).toHaveLength(1)
    await user.keyboard('{ArrowDown}')
    expect(line).toHaveValue('east')
    await user.keyboard('{Escape}')
    expect(line).toHaveValue('')
    expect(search).toHaveValue('standard')
    expect(bodyText()).toHaveLength(2)
    await user.click(search)
    await user.keyboard('{Escape}')
    expect(search).toHaveValue('')
    expect(bodyText()).toHaveLength(3)
  })

  it('a row click opens the row, a click on a checkbox only selects it', async () => {
    const user = userEvent.setup()
    const onRowOpen = vi.fn()
    render(<SchemaGrid {...props({ onRowOpen })} />)
    await user.click(screen.getByText('South'))
    expect(onRowOpen).toHaveBeenCalledWith(batch[1], 'f2')
    onRowOpen.mockClear()
    await user.click(screen.getByRole('checkbox', { name: 'Select row f3' }))
    expect(onRowOpen).not.toHaveBeenCalled()
    expect(screen.getByRole('checkbox', { name: 'Select row f3' })).toBeChecked()
  })
})

describe('columns', () => {
  it('resizes a column from the keyboard and the pointer within its bounds', () => {
    render(<SchemaGrid {...props()} />)
    const handle = screen.getByRole('separator', { name: 'Resize Line' })
    expect(handle).toHaveAttribute('aria-valuenow', '120')
    fireEvent.keyDown(handle, { key: 'ArrowRight' })
    expect(handle).toHaveAttribute('aria-valuenow', '128')
    fireEvent.keyDown(handle, { key: 'ArrowLeft' })
    fireEvent.keyDown(handle, { key: 'ArrowLeft' })
    expect(handle).toHaveAttribute('aria-valuenow', '112')
    fireEvent.keyDown(handle, { key: 'ArrowDown' })
    expect(handle).toHaveAttribute('aria-valuenow', '112')
    expect(activeRowText()).toContain('North')

    const capture = vi.fn()
    Object.defineProperty(handle, 'setPointerCapture', { value: capture, configurable: true })
    fireEvent.pointerDown(handle, { clientX: 100, pointerId: 7 })
    expect(capture).toHaveBeenCalledWith(7)
    act(() => {
      handle.dispatchEvent(new MouseEvent('pointermove', { clientX: 150, bubbles: true }))
    })
    expect(handle).toHaveAttribute('aria-valuenow', '162')
    act(() => {
      handle.dispatchEvent(new MouseEvent('pointermove', { clientX: 1000, bubbles: true }))
    })
    expect(handle).toHaveAttribute('aria-valuenow', '480')
    act(() => {
      handle.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }))
      handle.dispatchEvent(new MouseEvent('pointermove', { clientX: 0, bubbles: true }))
    })
    expect(handle).toHaveAttribute('aria-valuenow', '480')
  })

  it('hides and reorders columns from the column menu and saves that state in a view', async () => {
    const user = userEvent.setup()
    const onSaveView = vi.fn()
    render(<SchemaGrid {...props({ onSaveView })} />)
    await user.click(screen.getByRole('button', { name: 'Columns' }))
    expect(screen.getByRole('button', { name: 'Columns' })).toHaveAttribute('aria-expanded', 'true')
    await user.click(screen.getByRole('checkbox', { name: 'Grade' }))
    expect(headerLabels()).toEqual(['', 'Line', 'Yarn cost'])
    await user.click(screen.getByRole('button', { name: 'Move Yarn cost left' }))
    expect(headerLabels()).toEqual(['', 'Line', 'Yarn cost'])
    await user.click(screen.getByRole('button', { name: 'Move Yarn cost left' }))
    expect(headerLabels()).toEqual(['', 'Yarn cost', 'Line'])
    await user.click(screen.getByRole('button', { name: 'Move select left' }))
    expect(headerLabels()).toEqual(['', 'Yarn cost', 'Line'])
    await user.click(screen.getByRole('button', { name: 'Move Yarn cost right' }))
    await user.click(screen.getByRole('button', { name: 'Move Yarn cost left' }))
    expect(headerLabels()).toEqual(['', 'Yarn cost', 'Line'])
    await user.click(screen.getByRole('button', { name: 'Save view' }))
    const saved = onSaveView.mock.calls.at(-1)?.[0]
    expect(saved.columns.order).toEqual(['c_sel', 'c_yarn', 'c_line', 'c_grade'])
    expect(saved.columns.hidden).toEqual(['c_grade'])
    expect(saved.columns.width).toMatchObject({ c_line: 120, c_yarn: 140 })
    expect(saved.query).toEqual({ sort: [], filters: [] })
    await user.click(screen.getByRole('checkbox', { name: 'Grade' }))
    expect(headerLabels()).toEqual(['', 'Yarn cost', 'Line', 'Grade'])
  })

  it('sorts money as decimal strings, not as text', async () => {
    const user = userEvent.setup()
    render(<SchemaGrid {...props()} />)
    await user.click(screen.getByRole('button', { name: /Yarn cost/ }))
    expect(shedOrder()).toEqual(['South', 'North', 'East'])
    expect(screen.getByRole('columnheader', { name: /Yarn cost/ })).toHaveAttribute('aria-sort', 'ascending')
    await user.click(screen.getByRole('button', { name: /Yarn cost/ }))
    expect(shedOrder()).toEqual(['East', 'North', 'South'])
    expect(screen.getByText('US$15,400.25')).toBeTruthy()
  })
})

describe('saved views', () => {
  it('applies a view with columns and returns to the layout default', async () => {
    const user = userEvent.setup()
    const onViewSelect = vi.fn()
    render(
      <SchemaGrid
        {...props({
          layout: {
            schemaVersion: 1,
            kind: 'grid',
            id: 'batches',
            rowKey: '/id',
            columns,
            defaultSort: [{ pointer: '/line', dir: 'asc' }],
          },
          onViewSelect,
          views: [
            {
              id: 'costly',
              name: 'Costly first',
              scope: 'personal',
              query: { sort: [{ pointer: '/yarn', dir: 'desc' }], filters: [{ pointer: '/grade', op: 'contains', value: 'Standard' }], q: 'US$' },
              columns: { order: ['c_yarn', 'c_line', 'c_grade', 'c_sel'], hidden: ['c_grade'], width: { c_yarn: 200 } },
            },
          ],
        })}
      />,
    )
    expect(shedOrder()).toEqual(['East', 'North', 'South'])
    await user.click(screen.getByRole('combobox', { name: 'Saved view' }))
    await user.click(await screen.findByTitle('Costly first'))
    expect(onViewSelect).toHaveBeenCalledWith('costly')
    expect(headerLabels()).toEqual(['Yarn cost', 'Line', ''])
    expect(screen.getByRole('separator', { name: 'Resize Yarn cost' })).toHaveAttribute('aria-valuenow', '200')
    expect(bodyText().map((row) => row.slice(0, 9))).toEqual(['US$15,400', 'US$1,200.'])
    expect(screen.getByRole('searchbox', { name: 'Search loaded rows' })).toHaveValue('US$')

    await user.click(screen.getByRole('combobox', { name: 'Saved view' }))
    await user.click(await screen.findByTitle('Layout default'))
    expect(screen.getByRole('searchbox', { name: 'Search loaded rows' })).toHaveValue('')
    expect(bodyText()).toHaveLength(3)
    expect(bodyText()[0]).toContain('East')
  })
})

describe('selection', () => {
  it('reports controlled selection to the host and leaves the checkboxes to the host value', async () => {
    const user = userEvent.setup()
    const onSelectionChange = vi.fn()
    render(<SchemaGrid {...props({ selectedIds: ['f1'], onSelectionChange })} />)
    await user.click(screen.getByRole('checkbox', { name: 'Select row f3' }))
    expect(onSelectionChange).toHaveBeenLastCalledWith(['f1', 'f3'])
    expect(screen.getByRole('checkbox', { name: 'Select row f3' })).not.toBeChecked()
    await user.click(screen.getByRole('checkbox', { name: 'Select all loaded rows' }))
    expect(onSelectionChange).toHaveBeenLastCalledWith(['f1', 'f2', 'f3'])
  })

  it('drops rows that succeeded from an uncontrolled selection and speaks the page in server mode', async () => {
    const user = userEvent.setup()
    function Harness() {
      const [results, setResults] = useState<RowResult[]>([])
      return (
        <SchemaGrid
          {...props({
            mode: 'server',
            total: 3,
            bulkActions: [{ id: 'move', label: 'Move to line', tone: 'neutral', confirm: false }],
            onAction: () => setResults([{ id: 'f1', ok: true }, { id: 'f2', ok: false, error: 'Line full' }]),
            rowResults: results,
          })}
        />
      )
    }
    render(<Harness />)
    await user.click(screen.getByRole('checkbox', { name: 'Select row f1' }))
    await user.click(screen.getByRole('checkbox', { name: 'Select row f2' }))
    expect(screen.getByText('2 selected on this page')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Move to line' }))
    expect(screen.getByText('1 selected on this page')).toBeTruthy()
    expect(screen.getByRole('checkbox', { name: 'Select row f1' })).not.toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Select row f2' })).toBeChecked()
    expect(screen.getByText('Line full')).toBeTruthy()
  })
})

describe('row actions', () => {
  const actions = () => [
    { id: 'weigh', label: 'Weigh' },
    { id: 'discard', label: 'Discard', tone: 'danger' as const, confirm: 'Discard this batch?' },
  ]

  it('moves between row actions with the arrow keys and keeps Enter inside the group', async () => {
    const user = userEvent.setup()
    const onRowOpen = vi.fn()
    const onRowAction = vi.fn()
    render(<SchemaGrid {...props({ rowActions: actions, onRowAction, onRowOpen })} />)
    const group = screen.getByRole('group', { name: 'Actions for row f1' })
    const weigh = within(group).getByRole('button', { name: 'Weigh' })
    const discard = within(group).getByRole('button', { name: 'Discard' })
    weigh.focus()
    await user.keyboard('{ArrowRight}')
    expect(discard).toHaveFocus()
    await user.keyboard('{ArrowRight}')
    expect(discard).toHaveFocus()
    await user.keyboard('{ArrowUp}')
    expect(weigh).toHaveFocus()
    await user.keyboard('{ArrowDown}{ArrowLeft}')
    expect(weigh).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(onRowAction).toHaveBeenCalledWith({ id: 'weigh', rowId: 'f1' })
    expect(onRowOpen).not.toHaveBeenCalled()
    weigh.blur()
    fireEvent.keyDown(group, { key: 'ArrowRight' })
    expect(document.body).toHaveFocus()
    weigh.focus()
    await user.keyboard('{Escape}')
    expect(weigh).toHaveFocus()
    expect(onRowOpen).not.toHaveBeenCalled()
  })

  it('confirms a row action that asks first and runs it only from the dialog', async () => {
    const user = userEvent.setup()
    const onRowAction = vi.fn()
    render(<SchemaGrid {...props({ rowActions: actions, onRowAction })} />)
    await user.click(within(screen.getByRole('group', { name: 'Actions for row f2' })).getByRole('button', { name: 'Discard' }))
    const dialog = screen.getByRole('alertdialog', { name: 'Discard' })
    expect(dialog).toHaveTextContent('Discard this batch?')
    expect(onRowAction).not.toHaveBeenCalled()
    await user.click(within(dialog).getByRole('button', { name: 'Discard' }))
    expect(onRowAction).toHaveBeenCalledWith({ id: 'discard', rowId: 'f2' })
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('does not focus actions that the layout hides', async () => {
    const user = userEvent.setup()
    render(
      <SchemaGrid
        {...props({
          rowActions: actions,
          layout: {
            schemaVersion: 1,
            kind: 'grid',
            id: 'batches',
            rowKey: '/id',
            columns: [...columns, { id: 'c_act', pointer: '$actions', hidden: true }],
          },
        })}
      />,
    )
    activeCell().focus()
    await user.keyboard('a')
    expect(activeCell()).toHaveFocus()
    expect(screen.queryByRole('button', { name: 'Weigh' })).toBeNull()
  })

  it('opens the narrow menu, closes it with Escape, and runs a menu item', async () => {
    mockViewport(390)
    const user = userEvent.setup()
    const onRowAction = vi.fn()
    render(<SchemaGrid {...props({ rowActions: actions, onRowAction })} />)
    const toggle = screen.getByRole('button', { name: 'Actions for row f1' })
    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('menuitem', { name: 'Weigh' })).toHaveFocus()
    await user.keyboard('{ArrowDown}')
    expect(screen.getByRole('menuitem', { name: 'Discard' })).toHaveFocus()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('menu')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Actions for row f1' }))
    await user.click(screen.getByRole('button', { name: 'Actions for row f1' }))
    expect(screen.queryByRole('menu')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Actions for row f1' }))
    await user.click(screen.getByRole('menuitem', { name: 'Discard' }))
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Discard this batch?')
    expect(onRowAction).not.toHaveBeenCalled()
  })
})

describe('confirm dialog', () => {
  it('traps Tab between its buttons and confirms on Enter only after the arm delay', async () => {
    const onAction = vi.fn()
    let now = 1_000_000
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    render(
      <SchemaGrid
        {...props({
          selectedIds: ['f1', 'f2'],
          bulkActions: [{ id: 'discard', label: 'Discard', tone: 'danger', detail: 'Two batches are still open' }],
          onAction,
        })}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }))
    const dialog = screen.getByRole('alertdialog', { name: 'Discard' })
    expect(dialog).toHaveTextContent('Two batches are still open')
    const cancel = within(dialog).getByRole('button', { name: 'Cancel' })
    const confirm = within(dialog).getByRole('button', { name: 'Discard 2 items' })
    expect(cancel).toHaveFocus()
    fireEvent.keyDown(cancel, { key: 'Tab', shiftKey: true })
    expect(confirm).toHaveFocus()
    fireEvent.keyDown(confirm, { key: 'Tab' })
    expect(cancel).toHaveFocus()
    const forward = fireEvent.keyDown(cancel, { key: 'Tab' })
    expect(forward).toBe(true)
    confirm.focus()
    const backward = fireEvent.keyDown(confirm, { key: 'Tab', shiftKey: true })
    expect(backward).toBe(true)
    fireEvent.keyDown(confirm, { key: 'x' })
    fireEvent.keyDown(confirm, { key: 'Enter' })
    expect(onAction).not.toHaveBeenCalled()
    now += 401
    fireEvent.keyDown(dialog, { key: 'Enter' })
    expect(onAction).not.toHaveBeenCalled()
    fireEvent.keyDown(confirm, { key: 'Enter' })
    expect(onAction).toHaveBeenCalledWith({ id: 'discard', ids: ['f1', 'f2'] })
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })
})

describe('cards', () => {
  it('opens, selects, expands, and acts on a card', async () => {
    mockViewport(390)
    const user = userEvent.setup()
    const onRowOpen = vi.fn()
    const onRowAction = vi.fn()
    render(
      <SchemaGrid
        {...props({
          onRowOpen,
          rowActions: () => [{ id: 'weigh', label: 'Weigh' }],
          onRowAction,
          renderRowDetail: (row) => <p>Yarn log for {String(row.line)}</p>,
        })}
      />,
    )
    const cards = screen.getByRole('list', { name: 'Cards' })
    const south = within(cards).getAllByRole('article')[1]
    if (!south) throw new Error('No second card')
    await user.click(within(south).getByRole('heading', { name: 'South' }))
    expect(onRowOpen).toHaveBeenCalledWith(batch[1], 'f2')
    onRowOpen.mockClear()
    await user.click(within(south).getByRole('checkbox', { name: 'Select row f2' }))
    expect(south.className).toContain('lmtq-grid-row-selected')
    expect(screen.getByText('1 selected in the loaded rows')).toBeTruthy()
    await user.click(within(south).getByRole('button', { name: 'Expand row f2' }))
    expect(within(south).getByText('Yarn log for South')).toBeTruthy()
    await user.click(within(south).getByRole('button', { name: 'Collapse row f2' }))
    expect(within(south).queryByText('Yarn log for South')).toBeNull()
    await user.click(within(south).getByRole('button', { name: 'Actions for row f2' }))
    await user.click(screen.getByRole('menuitem', { name: 'Weigh' }))
    expect(onRowAction).toHaveBeenCalledWith({ id: 'weigh', rowId: 'f2' })
    expect(onRowOpen).not.toHaveBeenCalled()
  })

  it('skips a card field that names the select column and shows the empty and filtered states', async () => {
    mockViewport(390)
    const user = userEvent.setup()
    const layout = {
      schemaVersion: 1,
      kind: 'grid',
      id: 'batches',
      rowKey: '/id',
      columns,
      card: { title: 'c_line', fields: ['c_sel', 'c_yarn'] },
    }
    const empty = render(<SchemaGrid {...props({ layout, rows: [], emptyMessage: 'No batches yet' })} />)
    expect(screen.getByText('No batches yet')).toBeTruthy()
    empty.unmount()

    render(<SchemaGrid {...props({ layout })} />)
    const first = screen.getAllByRole('article')[0]
    if (!first) throw new Error('No card')
    expect(first.querySelectorAll('dt')).toHaveLength(1)
    expect(first.querySelector('dt')?.textContent).toBe('Yarn cost')
    expect(first.querySelector('dd')?.textContent).toBe('US$1,200.50')
    await user.type(screen.getByRole('searchbox', { name: 'Search loaded rows' }), 'west')
    expect(screen.queryAllByRole('article')).toHaveLength(0)
    await user.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(screen.getAllByRole('article')).toHaveLength(3)
  })
})

describe('detail rows', () => {
  it('shows the empty and filtered states and keeps Enter on the expand button from opening the row', async () => {
    const user = userEvent.setup()
    const onRowOpen = vi.fn()
    const detail = (row: Record<string, unknown>) => <p>Inspection log for {String(row.line)}</p>
    const empty = render(<SchemaGrid {...props({ rows: [], renderRowDetail: detail })} />)
    expect(screen.getByText('No rows')).toBeTruthy()
    empty.unmount()

    render(<SchemaGrid {...props({ renderRowDetail: detail, onRowOpen })} />)
    screen.getByRole('button', { name: 'Expand row f1' }).focus()
    await user.keyboard('{Enter}')
    expect(screen.getByText('Inspection log for North')).toBeTruthy()
    expect(onRowOpen).not.toHaveBeenCalled()
    await user.type(screen.getByRole('searchbox', { name: 'Search loaded rows' }), 'west')
    expect(screen.getByText('No rows match filters')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(bodyText()).toHaveLength(3)
  })
})

describe('error state', () => {
  it('shows the host error with a retry and renders without a ResizeObserver', async () => {
    const user = userEvent.setup()
    const onRetry = vi.fn()
    const failed = render(<SchemaGrid {...props({ error: 'The batch list did not load', onRetry })} />)
    expect(screen.getByRole('alert')).toHaveTextContent('The batch list did not load')
    await user.click(screen.getByRole('button', { name: 'Retry' }))
    expect(onRetry).toHaveBeenCalledTimes(1)
    failed.unmount()

    vi.stubGlobal('ResizeObserver', undefined)
    render(<SchemaGrid {...props()} />)
    expect(screen.getByRole('grid', { name: 'Batches' })).toBeTruthy()
    expect(bodyText()).toHaveLength(3)
  })
})
