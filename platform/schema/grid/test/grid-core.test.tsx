// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { perfRows, queueProps, queueRows } from './support/fixture.js'
import { SchemaGrid, safeHttpUrl, useArmedAction } from '../src/index.js'
import { takeLookupBatch } from '../src/lookup-batch.js'
import { autoTone } from '../src/tone.js'
import { mockGridScrollport, mockViewport } from './dom.js'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('queue', () => {
  it('renders the fixture queue from a Grid Layout', () => {
    render(<SchemaGrid {...queueProps} theme="light" />)
    expect(screen.getByRole('grid', { name: 'Review queue' })).toBeTruthy()
    expect(screen.getAllByText('PO-10001').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Northwind Glass').length).toBeGreaterThan(0)
    expect(screen.getAllByText('3 lines').length).toBeGreaterThan(0)
    expect(screen.getAllByText('28 Oct 2026').length).toBeGreaterThan(0)
    expect(screen.getAllByText('92%').length).toBeGreaterThan(0)
    expect(screen.getByRole('link', { name: 'https://example.com/orders/10001' }).getAttribute('href')).toMatch(/^https:\/\//)
    expect(screen.getByText('call the supplier').closest('a')).toBeNull()
    expect(document.querySelector('.lmtq-root')?.getAttribute('data-theme')).toBe('light')
  })

  it('renders cards when the grid is narrower than 720px', () => {
    mockViewport(390)
    render(<SchemaGrid {...queueProps} theme="dark" />)
    expect(screen.getByRole('list', { name: 'Cards' })).toBeTruthy()
    expect(screen.queryByRole('grid')).toBeNull()
    expect(document.querySelector('.lmtq-root')?.getAttribute('data-theme')).toBe('dark')
    expect(screen.getAllByText('Northwind Glass').length).toBeGreaterThan(0)
  })
})

describe('links', () => {
  const hostile = [
    'javascript:alert(1)',
    'javascript://evil.example/alert(1)',
    'JAVASCRIPT:alert(1)',
    ' javascript:alert(1)',
    'java\tscript:alert(1)',
    'java\nscript:alert(1)',
    'java\rscript:alert(1)',
    'javascript%3Aalert(1)',
    'javascript&#58;alert(1)',
    'javascript&#x3a;alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'DATA:text/html,hi',
    'vbscript:msgbox(1)',
    '//evil.example/phish',
    ' \t//evil.example',
  ]

  it('link scheme rejects javascript', () => {
    for (const value of hostile) {
      expect(safeHttpUrl(value), value).toBeNull()
      const { container, unmount } = render(linkGrid(value))
      expect(screen.queryByRole('link'), value).toBeNull()
      expect(container.querySelector('a'), value).toBeNull()
      expect(container.innerHTML.toLowerCase(), value).not.toContain('href="javascript:')
      expect(container.innerHTML.toLowerCase(), value).not.toContain('href="data:')
      expect(container.innerHTML.toLowerCase(), value).not.toContain('href="vbscript:')
      if (value === 'javascript://evil.example/alert(1)') expect(screen.getByText(value), value).toBeTruthy()
      unmount()
    }
  })

  it('renders absolute http and https links only', () => {
    const { container } = render(linkGrid('https://example.com/orders/1'))
    const link = screen.getByRole('link')
    expect(link.getAttribute('href')).toBe('https://example.com/orders/1')
    expect(link.getAttribute('rel')).toBe('noopener noreferrer')
    expect(link.getAttribute('target')).toBe('_blank')
    expect(link.textContent).toBe('https://example.com/orders/1')
    expect(container.innerHTML).not.toContain('dangerously' + 'SetInnerHTML')
  })
})

describe('hasMore', () => {
  it('shows the loaded-rows notice when hasMore is set', () => {
    render(<SchemaGrid {...queueProps} hasMore />)
    expect(screen.getByText(`Sorted and filtered within the ${queueRows.length} loaded rows`)).toBeTruthy()
  })

  it('hides the notice when every row is loaded', () => {
    render(<SchemaGrid {...queueProps} hasMore={false} />)
    expect(screen.queryByText(/loaded rows/)).toBeNull()
  })
})

describe('bulk confirm', () => {
  it('bulk Enter on open does not confirm', async () => {
    // The guard compares wall-clock time, so the clock stands still while the dialog is under test.
    const clock = vi.spyOn(Date, 'now').mockReturnValue(1_000_000)
    const onAction = vi.fn()
    const user = userEvent.setup()
    render(<SchemaGrid {...queueProps} onAction={onAction} />)
    await user.click(screen.getByRole('checkbox', { name: 'Select row r1' }))
    await user.click(screen.getByRole('button', { name: 'Approve' }))
    const cancel = screen.getByRole('button', { name: 'Cancel' })
    expect(cancel).toHaveFocus()
    const confirm = screen.getByRole('button', { name: 'Approve 1 item' })
    confirm.focus()
    confirm.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(onAction).not.toHaveBeenCalled()
    await user.keyboard('{Enter}')
    expect(onAction).not.toHaveBeenCalled()
    clock.mockRestore()
  })

  it('confirm button runs the bulk action', async () => {
    const onAction = vi.fn()
    const user = userEvent.setup()
    render(<SchemaGrid {...queueProps} onAction={onAction} />)
    await user.click(screen.getByRole('checkbox', { name: 'Select row r1' }))
    await user.click(screen.getByRole('checkbox', { name: 'Select row r2' }))
    await user.click(screen.getByRole('button', { name: 'Approve' }))
    expect(screen.getByText('2 are flagged')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Approve 2 items' }))
    expect(onAction).toHaveBeenCalledWith({ id: 'approve', ids: expect.arrayContaining(['r1', 'r2']) })
  })
})

describe('useArmedAction', () => {
  it('armed hint clears after 5 s', () => {
    vi.useFakeTimers()
    const onConfirm = vi.fn()
    render(<ArmedHarness onConfirm={onConfirm} />)
    fireEvent.click(screen.getByRole('button', { name: 'Decide' }))
    expect(screen.getByRole('status').textContent).toBe('Press Enter to confirm')
    expect(onConfirm).not.toHaveBeenCalled()
    act(() => {
      vi.advanceTimersByTime(5000)
    })
    expect(screen.queryByText('Press Enter to confirm')).toBeNull()
    vi.useRealTimers()
  })

  it('armed hint clears on blur', () => {
    const onConfirm = vi.fn()
    render(<ArmedHarness onConfirm={onConfirm} />)
    const button = screen.getByRole('button', { name: 'Decide' })
    fireEvent.click(button)
    expect(screen.getByText('Press Enter to confirm')).toBeTruthy()
    fireEvent.blur(button)
    expect(screen.queryByText('Press Enter to confirm')).toBeNull()
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('Enter confirms only after the action is armed', () => {
    vi.useFakeTimers()
    const onConfirm = vi.fn()
    render(<ArmedHarness onConfirm={onConfirm} />)
    const button = screen.getByRole('button', { name: 'Decide' })
    fireEvent.keyDown(button, { key: 'Enter' })
    expect(onConfirm).not.toHaveBeenCalled()
    expect(screen.getByText('Press Enter to confirm')).toBeTruthy()
    act(() => {
      vi.advanceTimersByTime(400)
    })
    fireEvent.keyDown(button, { key: 'Enter' })
    expect(onConfirm).toHaveBeenCalledOnce()
    vi.useRealTimers()
  })
})

describe('client behaviour', () => {
  it('sorts, filters, and searches loaded rows', async () => {
    const user = userEvent.setup()
    render(<SchemaGrid {...queueProps} />)
    const body = document.querySelectorAll('tbody .lmtq-grid-row')
    expect(body[0]?.textContent).toContain('PO-10005')
    await user.click(screen.getByRole('button', { name: /^PO/ }))
    expect(document.querySelector('tbody .lmtq-grid-row')?.textContent).toContain('PO-10001')
    await user.type(screen.getByRole('textbox', { name: 'Filter Supplier' }), 'lumen')
    expect(screen.getByText('PO-10002')).toBeTruthy()
    expect(screen.queryByText('PO-10001')).toBeNull()
    await user.clear(screen.getByRole('textbox', { name: 'Filter Supplier' }))
    await user.type(screen.getByRole('searchbox', { name: 'Search loaded rows' }), 'HARBOUR')
    expect(screen.getByText('PO-10003')).toBeTruthy()
    expect(screen.queryByText('PO-10001')).toBeNull()
  })

  it('shows an empty filter state and a host empty message', async () => {
    const user = userEvent.setup()
    const { rerender } = render(<SchemaGrid {...queueProps} />)
    await user.type(screen.getByRole('searchbox', { name: 'Search loaded rows' }), 'zzzz-no-match')
    expect(screen.getByText(/No rows match filters/)).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(screen.getByText('PO-10001')).toBeTruthy()
    rerender(<SchemaGrid {...queueProps} rows={[]} />)
    expect(screen.getByText('No rows in the queue')).toBeTruthy()
  })

  it('shows loading and error states without a stack', () => {
    const onRetry = vi.fn()
    const { rerender } = render(<SchemaGrid {...queueProps} loading />)
    expect(document.querySelector('.lmtq-root')?.getAttribute('aria-busy')).toBe('true')
    expect(document.querySelectorAll('.lmtq-grid-skeleton-row').length).toBeGreaterThan(0)
    rerender(<SchemaGrid {...queueProps} error="The queue could not be loaded" onRetry={onRetry} />)
    expect(screen.getByRole('alert').textContent).toContain('The queue could not be loaded')
    expect(screen.getByRole('alert').textContent).not.toContain(' at ')
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(onRetry).toHaveBeenCalledOnce()
  })

  it('moves with the keyboard and does not steal keys from the search box', async () => {
    const onRowOpen = vi.fn()
    const user = userEvent.setup()
    render(<SchemaGrid {...queueProps} onRowOpen={onRowOpen} />)
    const first = document.querySelector<HTMLElement>('[data-lmtq-active="true"]')
    first?.focus()
    await user.keyboard('{ArrowDown}')
    await user.keyboard('{Enter}')
    expect(onRowOpen).toHaveBeenCalled()
    await user.keyboard('/')
    expect(document.activeElement).toBe(screen.getByRole('searchbox', { name: 'Search loaded rows' }))
    await user.keyboard('j')
    expect(screen.getByRole('searchbox').getAttribute('value') ?? (screen.getByRole('searchbox') as HTMLInputElement).value).toBe('j')
  })

  it('select all speaks about this page', async () => {
    const user = userEvent.setup()
    render(<SchemaGrid {...queueProps} />)
    await user.click(screen.getByRole('checkbox', { name: 'Select all loaded rows' }))
    expect(screen.getByText(`${queueRows.length} selected in the loaded rows`)).toBeTruthy()
  })

  it('keeps a stable auto tone and nests counts', () => {
    expect(autoTone('  Harbour and Co ')).toBe(autoTone('harbour and co'))
    expect(autoTone('EMEA')).toBe(autoTone('emea'))
    render(<SchemaGrid {...queueProps} />)
    expect(screen.getByText('2 taxes')).toBeTruthy()
    expect(screen.getByText('1 tax')).toBeTruthy()
    expect(screen.getByText('1 line')).toBeTruthy()
    expect(screen.getByText('0 lines')).toBeTruthy()
  })
})

describe('virtualisation', () => {
  it('virtualises rows above 100', () => {
    mockGridScrollport()
    render(<SchemaGrid {...queueProps} rows={perfRows(120)} hasMore={false} />)
    const rendered = document.querySelectorAll('tbody .lmtq-grid-row')
    expect(rendered.length).toBeGreaterThan(0)
    expect(rendered.length).toBeLessThan(120)
  })
})

describe('server mode', () => {
  it('emits a query and leaves row order to the host', () => {
    const onQueryChange = vi.fn()
    render(<SchemaGrid {...queueProps} mode="server" onQueryChange={onQueryChange} />)
    expect(onQueryChange).toHaveBeenCalled()
    const query = onQueryChange.mock.calls.at(-1)?.[0] as { sort: { pointer: string; dir: string }[] }
    expect(query.sort[0]).toEqual({ pointer: '$age', dir: 'desc' })
    expect(document.querySelector('tbody .lmtq-grid-row')?.textContent).toContain('PO-10001')
  })
})

describe('lookup batch', () => {
  it('lookup batches at most 200 keys', () => {
    expect(takeLookupBatch(Array.from({ length: 250 }, (_, index) => index)).length).toBe(200)
  })
})

// The budgets are for a reference machine. A slower development machine sets LMTQ_PERF_BUDGET_SCALE
// above 1. The default keeps the budgets as written. CI skips this block in its parallel test run
// (LMTQ_SKIP_PERF_TESTS=1) and runs it alone in its own step, where nothing competes for the CPU.
const SEARCH_KEYSTROKE_BUDGET_MS = 500
const budgetScale = Math.max(1, Number(process.env.LMTQ_PERF_BUDGET_SCALE ?? '1') || 1)

describe.skipIf(process.env.LMTQ_SKIP_PERF_TESTS === '1')('performance', () => {
  it('10k-row fixture meets the 10k-row budget', () => {
    mockGridScrollport()
    const rows = perfRows(10_000)
    const paintStart = performance.now()
    render(<SchemaGrid {...queueProps} rows={rows} hasMore={false} label="Perf" />)
    const paint = performance.now() - paintStart
    const rendered = document.querySelectorAll('tbody .lmtq-grid-row')
    expect(rendered.length).toBeGreaterThan(0)
    expect(rendered.length).toBeLessThan(80)
    expect(paint).toBeLessThan(500 * budgetScale)

    // The budget times the sort and its render, not the accessibility-tree query that finds the button.
    const sortButton = screen.getByRole('button', { name: /^PO/ })
    const sortStart = performance.now()
    act(() => {
      sortButton.click()
    })
    expect(performance.now() - sortStart).toBeLessThan(200 * budgetScale)

    const scroller = document.querySelector('.lmtq-grid-scroll')
    expect(scroller).toBeTruthy()
    for (let step = 1; step <= 40; step += 1) {
      act(() => {
        if (scroller) scroller.scrollTop = step * 36
        scroller?.dispatchEvent(new Event('scroll'))
      })
    }
    const scrolledRows = document.querySelectorAll('tbody .lmtq-grid-row')
    expect(scrolledRows.length).toBeGreaterThan(0)
    expect(scrolledRows.length).toBeLessThan(80)
  })

  it('#159 TC2 a search keystroke on 50,000 rows stays under its time ceiling', () => {
    mockGridScrollport()
    render(<SchemaGrid {...queueProps} rows={perfRows(50_000)} hasMore={false} label="Large" />)
    const search = screen.getByRole('searchbox', { name: 'Search loaded rows' })
    // The first keystroke builds each row's search text; the ones after it reuse that text.
    fireEvent.change(search, { target: { value: 'P' } })

    const keystrokeStart = performance.now()
    fireEvent.change(search, { target: { value: 'PO-4999' } })
    const keystroke = performance.now() - keystrokeStart

    expect(screen.getByText('PO-49990')).toBeTruthy()
    expect(document.querySelectorAll('tbody .lmtq-grid-row')).toHaveLength(10)
    expect(keystroke).toBeLessThan(SEARCH_KEYSTROKE_BUDGET_MS * budgetScale)
  })
})

function ArmedHarness({ onConfirm }: { onConfirm: () => void }) {
  const armed = useArmedAction({ onConfirm })
  const [note, setNote] = useState('')
  return (
    <div>
      <button
        type="button"
        {...armed.buttonProps}
        onClick={(event) => {
          armed.buttonProps.onClick(event)
          setNote(armed.armed ? 'armed' : 'idle')
        }}
      >
        Decide
      </button>
      {armed.hint ? <span {...armed.hintProps}>{armed.hint}</span> : null}
      <span>{note}</span>
    </div>
  )
}

function linkGrid(value: string) {
  return (
    <SchemaGrid
      label="Links"
      locale="en-GB"
      dataSchema={{
        $schema: 'http://json-schema.org/draft-07/schema#',
        'x-loomtiq': { version: 1 },
        type: 'object',
        additionalProperties: false,
        properties: {
          id: { type: 'string' },
          website: { type: 'string', format: 'uri' },
        },
      }}
      layout={{
        schemaVersion: 1,
        kind: 'grid',
        id: 'links',
        rowKey: '/id',
        columns: [{ id: 'c_link', pointer: '/website', label: 'Website', display: 'link' }],
      }}
      rows={[{ id: '1', website: value }]}
    />
  )
}
