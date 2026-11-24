// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { queueProps, queueRows } from './support/fixture.js'
import { SchemaGrid } from '../src/index.js'

afterEach(cleanup)

async function chooseView(user: ReturnType<typeof userEvent.setup>, label: string) {
  await user.click(screen.getByRole('combobox', { name: 'Saved view' }))
  await user.click(await screen.findByTitle(label))
}

describe('saved views', () => {
  it('server-mode counts come from the host', () => {
    const { rerender } = render(<SchemaGrid {...queueProps} mode="server" />)
    expect(screen.getByLabelText('Row count')).toHaveTextContent('The host did not provide a row count')
    expect(screen.queryByText(`${queueRows.length} rows`)).toBeNull()
    rerender(<SchemaGrid {...queueProps} mode="server" total={500} />)
    expect(screen.getByLabelText('Row count')).toHaveTextContent('500 rows')
    expect(screen.queryByText(`${queueRows.length} rows`)).toBeNull()
    rerender(<SchemaGrid {...queueProps} mode="server" total={500} totalIsEstimate />)
    expect(screen.getByLabelText('Row count')).toHaveTextContent('About 500 rows')
  })
})

describe('saved views', () => {
  it('applies a checked view and leaves a rejected view unchanged', async () => {
    const user = userEvent.setup()
    const onQueryChange = vi.fn()
    const onSaveView = vi.fn()
    const ids = (queueProps.layout as { columns: { id: string }[] }).columns.map((column) => column.id)
    render(
      <SchemaGrid
        {...queueProps}
        mode="server"
        total={500}
        onQueryChange={onQueryChange}
        onSaveView={onSaveView}
        views={[
          {
            id: 'bad',
            name: 'Bad',
            scope: 'personal',
            query: { sort: [{ pointer: '/lines', dir: 'asc' }], filters: [] },
          },
          {
            id: 'good',
            name: 'Good',
            scope: 'shared',
            query: {
              sort: [{ pointer: '/poNumber', dir: 'desc' }],
              filters: [{ pointer: '/supplier', op: 'eq', value: 'Northwind Glass' }],
            },
            columns: { order: ids, hidden: [], width: { c_po: 140 } },
          },
        ]}
      />,
    )
    await chooseView(user, 'Bad')
    expect(screen.getByRole('alert')).toHaveTextContent('Sort is not allowed on /lines')
    expect(onQueryChange.mock.calls.at(-1)?.[0].sort[0]).toEqual({ pointer: '$age', dir: 'desc' })
    expect(document.querySelector('tbody .lmtq-grid-row')?.textContent).toContain('PO-10001')

    await chooseView(user, 'Good')
    const query = onQueryChange.mock.calls.at(-1)?.[0]
    expect(query.sort).toEqual([{ pointer: '/poNumber', dir: 'desc' }])
    expect(query.filters).toEqual([{ pointer: '/supplier', op: 'eq', value: 'Northwind Glass' }])
    expect(query.page).toEqual({ size: 50 })
    expect(document.querySelector('tbody .lmtq-grid-row')?.textContent).toContain('PO-10001')

    await user.click(screen.getByRole('button', { name: 'Save view' }))
    expect(onSaveView.mock.calls.at(-1)?.[0].query.page).toBeUndefined()
    expect(onSaveView.mock.calls.at(-1)?.[0].query.sort[0].pointer).toBe('/poNumber')

    cleanup()
    render(
      <SchemaGrid
        {...queueProps}
        mode="client"
        views={[
          {
            id: 'eq',
            name: 'Exact',
            scope: 'personal',
            query: { sort: [], filters: [{ pointer: '/supplier', op: 'eq', value: 'x' }] },
          },
        ]}
      />,
    )
    await chooseView(user, 'Exact')
    expect(screen.getByRole('alert')).toHaveTextContent('client mode cannot apply')
    expect(document.querySelectorAll('tbody .lmtq-grid-row')).toHaveLength(queueRows.length)

    cleanup()
    render(
      <SchemaGrid
        {...queueProps}
        mode="client"
        views={[
          {
            id: 'text',
            name: 'Text',
            scope: 'personal',
            query: { sort: [{ pointer: '/poNumber', dir: 'asc' }], filters: [{ pointer: '/supplier', op: 'contains', value: 'Northwind' }], q: 'glass' },
          },
        ]}
      />,
    )
    await chooseView(user, 'Text')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(document.body.textContent).toContain('Northwind Glass')
  })
})
