// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import axe from 'axe-core'
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SchemaDataSource, LookupFilter, LookupPage, LookupPaging } from '@loomtiq/schema-core'
import { SchemaForm } from '../src/index.js'

const here = dirname(fileURLToPath(import.meta.url))

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  document.head.querySelectorAll('style').forEach((node) => node.remove())
})

function installStyles() {
  const tokens = readFileSync(join(here, '../../core/src/theme/tokens.css'), 'utf8')
  const form = readFileSync(join(here, '../src/form.css'), 'utf8')
  const style = document.createElement('style')
  style.textContent = `${tokens}\n${form}`
  document.head.append(style)
}

interface LookupDocs {
  dataSchema: { type: string; title: string; properties: Record<string, Record<string, unknown>> }
  uiSchema: Record<string, Record<string, unknown>>
}

function lookupSchema(pageSize?: 10 | 25 | 50): LookupDocs {
  return {
    dataSchema: {
      type: 'object',
      title: 'Supplier lookup',
      properties: {
        country: { type: 'string', title: 'Country' },
        supplierId: {
          type: 'string',
          title: 'Supplier',
          'x-loomtiq': {
            lookup: {
              source: 'suppliers',
              valueColumn: 'code',
              filter: { column: 'country', fromPointer: '/country' },
            },
          },
        },
      },
    },
    uiSchema: {
      'ui:loomtiq': {
        version: 1,
        sections: [{ id: 's', title: 'Supplier', columns: 1, fields: ['/country', '/supplierId'] }],
      },
      supplierId: {
        'ui:loomtiq': {
          widget: 'dataset-lookup',
          source: 'suppliers',
          valueColumn: 'code',
          labelColumn: 'name',
          extraColumns: ['city'],
          ...(pageSize ? { pageSize } : {}),
          filter: { column: 'country', fromPointer: '/country' },
        },
      },
    },
  }
}

function sourceOf(search: SchemaDataSource['search'], minQueryLength = 2): SchemaDataSource & { search: SchemaDataSource['search'] } {
  return {
    id: 'suppliers',
    label: 'Suppliers',
    minQueryLength,
    async listColumns() {
      return []
    },
    search,
    async getByKey() {
      return []
    },
  }
}

describe('lookup search', () => {
  it('searches only after 250ms and minQueryLength, with the dropdown size, and never with an empty query', async () => {
    vi.useFakeTimers()
    const search = vi.fn(async (_query: string, _filters: LookupFilter[], _paging: LookupPaging): Promise<LookupPage> => {
      return { rows: [{ key: 'NWG-001', values: { name: 'Northwind Glass', city: 'Riverside' } }], minQueryLength: 2 }
    })
    const docs = lookupSchema(25)
    const { unmount } = render(
      <SchemaForm {...docs} dataSources={[sourceOf(search)]} value={{ country: 'IN' }} before={{ country: 'IN' }} />,
    )
    const box = screen.getByRole('combobox', { name: 'Supplier' })
    await vi.advanceTimersByTimeAsync(300)
    expect(search).not.toHaveBeenCalled()

    fireEvent.change(box, { target: { value: 'n' } })
    await vi.advanceTimersByTimeAsync(250)
    expect(search).not.toHaveBeenCalled()

    fireEvent.change(box, { target: { value: 'no' } })
    await vi.advanceTimersByTimeAsync(249)
    expect(search).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(search).toHaveBeenCalledTimes(1)
    expect(search.mock.calls[0]?.[0]).toBe('no')
    expect(search.mock.calls[0]?.[1]).toEqual([{ column: 'country', op: 'eq', value: 'IN' }])
    expect(search.mock.calls[0]?.[2]).toEqual({ limit: 25 })
    expect(search.mock.calls[0]?.[2].limit).not.toBeUndefined()

    fireEvent.change(box, { target: { value: '   ' } })
    await vi.advanceTimersByTimeAsync(250)
    expect(search).toHaveBeenCalledTimes(1)
    unmount()

    const open = vi.fn(async (_query: string, _filters: LookupFilter[], _paging: LookupPaging) => ({ rows: [], minQueryLength: 1 }))
    const plain = lookupSchema()
    plain.dataSchema.properties.supplierId!['x-loomtiq'] = { lookup: { source: 'suppliers', valueColumn: 'code' } }
    plain.uiSchema.supplierId!['ui:loomtiq'] = {
      widget: 'dataset-lookup',
      source: 'suppliers',
      valueColumn: 'code',
      labelColumn: 'name',
    }
    render(<SchemaForm {...plain} dataSources={[sourceOf(open, 1)]} value={{}} before={{}} />)
    fireEvent.change(screen.getByRole('combobox', { name: 'Supplier' }), { target: { value: 'a' } })
    await vi.advanceTimersByTimeAsync(250)
    expect(open.mock.calls[0]?.[2]).toEqual({ limit: 10 })
  })
})

describe('lookup combobox', () => {
  it('chooses a row from the keyboard and has no serious axe violations', async () => {
    installStyles()
    const search = vi.fn(
      async (): Promise<LookupPage> => ({
        rows: [
          { key: 'NWG-001', values: { name: 'Northwind Glass', city: 'Riverside' } },
          { key: 'S-0042', values: { name: '<img src=x onerror=alert(1)>', city: 'Northgate' } },
        ],
      }),
    )
    const onChange = vi.fn()
    const docs = lookupSchema()
    docs.dataSchema.properties.supplierId!['x-loomtiq'] = { lookup: { source: 'suppliers', valueColumn: 'code' } }
    docs.uiSchema.supplierId!['ui:loomtiq'] = {
      widget: 'dataset-lookup',
      source: 'suppliers',
      valueColumn: 'code',
      labelColumn: 'name',
      extraColumns: ['city'],
    }
    render(<SchemaForm {...docs} dataSources={[sourceOf(search, 1)]} onChange={onChange} />)
    const box = screen.getByRole('combobox', { name: 'Supplier' })
    await userEvent.type(box, 'no')
    expect(await screen.findByRole('option', { name: /Northwind Glass · Riverside/ })).toBeTruthy()
    expect(document.querySelector('img')).toBeNull()
    expect(screen.getByRole('option', { name: /<img src=x onerror=alert\(1\)>/ })).toBeTruthy()
    await userEvent.keyboard('{ArrowDown}{Enter}')
    await waitFor(() => expect(onChange.mock.calls.at(-1)?.[0]).toMatchObject({ supplierId: 'S-0042' }))
    const result = await axe.run(document.body, { resultTypes: ['violations'] })
    const serious = result.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical')
    expect(serious.map((item) => item.id)).toEqual([])
  })
})

describe('lookup widget behaviour', () => {
  it('keeps a value that no longer matches the dependency and offers free text, the next page, and retry', async () => {
    const search = vi.fn(async (query: string, filters: LookupFilter[], paging: LookupPaging): Promise<LookupPage> => {
      if (query === 'fail') throw new Error('down')
      if (paging.cursor === '2') return { rows: [{ key: 'S-0042', values: { name: 'Harbor Steel' } }] }
      if (filters[0]?.value === 'NP') return { rows: [] }
      return {
        rows: [{ key: 'NWG-001', values: { name: 'Northwind Glass' } }],
        nextCursor: '2',
      }
    })
    const onChange = vi.fn()
    const docs = lookupSchema()
    docs.uiSchema.supplierId!['ui:loomtiq'] = {
      ...(docs.uiSchema.supplierId!['ui:loomtiq'] as Record<string, unknown>),
      allowFreeText: true,
    }
    docs.dataSchema.properties.supplierId!['x-loomtiq'] = {
      lookup: { source: 'suppliers', valueColumn: 'code', filter: { column: 'country', fromPointer: '/country' }, allowFreeText: true },
    }
    render(
      <SchemaForm
        {...docs}
        dataSources={[sourceOf(search, 1)]}
        value={{ country: '', supplierId: 'NWG-001' }}
        before={{ country: '', supplierId: 'NWG-001' }}
        onChange={onChange}
      />,
    )
    expect(screen.getByText('Choose country first')).toBeTruthy()
    expect(screen.getByRole('combobox', { name: 'Supplier' })).toBeDisabled()
    expect(search).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText('Country'), { target: { value: 'NP' } })
    expect(await screen.findByText('No longer matches country')).toBeTruthy()
    expect(onChange.mock.calls.at(-1)?.[0]).toMatchObject({ supplierId: 'NWG-001', country: 'NP' })
    fireEvent.change(screen.getByLabelText('Country'), { target: { value: 'IN' } })

    fireEvent.change(screen.getByRole('combobox', { name: 'Supplier' }), { target: { value: 'use-me' } })
    expect(await screen.findByRole('option', { name: "Use 'use-me'" })).toBeTruthy()
    fireEvent.mouseDown(screen.getByRole('option', { name: "Use 'use-me'" }))
    await waitFor(() => expect(onChange.mock.calls.at(-1)?.[0]).toMatchObject({ supplierId: 'use-me' }))

    fireEvent.change(screen.getByRole('combobox', { name: 'Supplier' }), { target: { value: 'nor' } })
    fireEvent.click(await screen.findByRole('button', { name: 'More results' }))
    await waitFor(() => expect(search.mock.calls.some((call) => call[2]?.cursor === '2')).toBe(true))

    fireEvent.change(screen.getByRole('combobox', { name: 'Supplier' }), { target: { value: 'fail' } })
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeTruthy()
    expect(screen.getByRole('combobox', { name: 'Supplier' })).toHaveValue('fail')
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(search.mock.calls.filter((call) => call[0] === 'fail').length).toBeGreaterThan(1))
  })

  it('shows a resolved label for a read-only lookup and stays unconfigured without a source', () => {
    const docs = lookupSchema()
    docs.dataSchema.properties.supplierId! = {
      type: 'string',
      title: 'Supplier',
      readOnly: true,
      'x-loomtiq': { lookup: { source: 'suppliers', valueColumn: 'code' } },
    }
    docs.uiSchema.supplierId!['ui:loomtiq'] = {
      widget: 'dataset-lookup',
      display: 'lookup',
      source: 'suppliers',
      valueColumn: 'code',
      labelColumn: 'name',
    }
    const { unmount } = render(<SchemaForm {...docs} value={{ supplierId: 'NWG-001' }} before={{ supplierId: 'NWG-001' }} />)
    expect(screen.getByText('Lookup not configured')).toBeTruthy()
    unmount()
    render(
      <SchemaForm
        {...docs}
        dataSources={[
          {
            id: 'suppliers',
            label: 'Suppliers',
            async listColumns() {
              return []
            },
            async search() {
              return { rows: [] }
            },
            async getByKey(keys) {
              return keys.map((key) => ({ key, values: { name: 'Northwind Glass' } }))
            },
          },
        ]}
        value={{ supplierId: 'NWG-001' }}
        before={{ supplierId: 'NWG-001' }}
      />,
    )
    return screen.findByText('Northwind Glass')
  })

  it('shows an error and retries when getByKey fails', async () => {
    let calls = 0
    const docs = lookupSchema()
    docs.dataSchema.properties.supplierId!['x-loomtiq'] = { lookup: { source: 'suppliers', valueColumn: 'code' } }
    docs.uiSchema.supplierId!['ui:loomtiq'] = {
      widget: 'dataset-lookup',
      source: 'suppliers',
      valueColumn: 'code',
      labelColumn: 'name',
    }
    const source = {
      id: 'suppliers',
      label: 'Suppliers',
      async listColumns() {
        return []
      },
      async search() {
        return { rows: [] }
      },
      async getByKey(keys: Array<string | number>) {
        calls += 1
        if (calls === 1) throw new Error('down')
        return keys.map((key) => ({ key, values: { name: 'Northwind Glass' } }))
      },
    }
    const view = render(<SchemaForm {...docs} dataSources={[source]} value={{ supplierId: 'NWG-001' }} before={{ supplierId: 'NWG-001' }} />)
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeTruthy()
    expect(screen.getByText(/Couldn't load choices/)).toBeTruthy()
    expect(screen.queryByText('Northwind Glass')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByDisplayValue('Northwind Glass')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull()
    expect(calls).toBe(2)
    view.unmount()

    calls = 0
    docs.dataSchema.properties.supplierId! = {
      type: 'string',
      title: 'Supplier',
      readOnly: true,
      'x-loomtiq': { lookup: { source: 'suppliers', valueColumn: 'code' } },
    }
    docs.uiSchema.supplierId!['ui:loomtiq'] = {
      widget: 'dataset-lookup',
      display: 'lookup',
      source: 'suppliers',
      valueColumn: 'code',
      labelColumn: 'name',
    }
    render(<SchemaForm {...docs} dataSources={[source]} value={{ supplierId: 'NWG-001' }} before={{ supplierId: 'NWG-001' }} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('Northwind Glass')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull()
  })

  it('shows not found for an unknown stored key', async () => {
    const docs = lookupSchema()
    docs.dataSchema.properties.supplierId!['x-loomtiq'] = { lookup: { source: 'suppliers', valueColumn: 'code' } }
    docs.uiSchema.supplierId!['ui:loomtiq'] = {
      widget: 'dataset-lookup',
      source: 'suppliers',
      valueColumn: 'code',
      labelColumn: 'name',
    }
    render(
      <SchemaForm
        {...docs}
        value={{ supplierId: 'MISSING' }}
        before={{ supplierId: 'MISSING' }}
        dataSources={[
          {
            id: 'suppliers',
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
          },
        ]}
      />,
    )
    expect(await screen.findByText('not found')).toBeTruthy()
    expect(screen.getByRole('combobox', { name: 'Supplier' })).toHaveValue('MISSING')
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull()
  })

  it('shows an error when the key re-check fails instead of a mismatch', async () => {
    let calls = 0
    const docs = lookupSchema()
    render(
      <SchemaForm
        {...docs}
        value={{ country: 'IN', supplierId: 'NWG-001' }}
        before={{ country: 'IN', supplierId: 'NWG-001' }}
        dataSources={[
          {
            id: 'suppliers',
            label: 'Suppliers',
            async listColumns() {
              return []
            },
            async search() {
              calls += 1
              if (calls === 1) throw new Error('down')
              return { rows: [{ key: 'NWG-001', values: { name: 'Northwind Glass' } }] }
            },
            async getByKey(keys: Array<string | number>) {
              return keys.map((key) => ({ key, values: { name: 'Northwind Glass' } }))
            },
          },
        ]}
      />,
    )
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeTruthy()
    expect(screen.queryByText(/No longer matches/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(calls).toBe(2))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull())
    expect(screen.queryByText(/No longer matches/)).toBeNull()
  })
})
