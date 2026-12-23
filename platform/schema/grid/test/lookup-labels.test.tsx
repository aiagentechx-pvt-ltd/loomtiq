// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SchemaDataSource, LookupKey } from '@loomtiq/schema-core'
import { SchemaGrid } from '../src/index.js'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function tallScrollport() {
  Element.prototype.getBoundingClientRect = function () {
    const element = this as HTMLElement
    const height = element.classList?.contains('lmtq-grid-scroll') ? 20000 : 36
    return { width: 900, height, top: 0, left: 0, bottom: height, right: 900, x: 0, y: 0, toJSON() { return {} } }
  }
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get() {
      return (this as HTMLElement).classList?.contains('lmtq-grid-scroll') ? 20000 : 36
    },
  })
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get() {
      return 900
    },
  })
}

function gridSchema(lookup: boolean) {
  return {
    $schema: 'http://json-schema.org/draft-07/schema#',
    'x-loomtiq': { version: 1 },
    type: 'object',
    properties: {
      id: { type: 'string' },
      supplier: lookup
        ? { type: 'string', title: 'Supplier', 'x-loomtiq': { lookup: { source: 'suppliers', valueColumn: 'code' } } }
        : { type: 'string', title: 'Supplier' },
    },
  }
}

function layout(labelColumn?: string) {
  return {
    schemaVersion: 1,
    kind: 'grid',
    id: 'suppliers',
    rowKey: '/id',
    columns: [
      {
        id: 'c_sup',
        pointer: '/supplier',
        label: 'Supplier',
        display: 'lookup',
        ...(labelColumn ? { labelColumn } : {}),
      },
    ],
  }
}

describe('grid labels', () => {
  it('resolves 120 distinct keys from 500 rows in one getByKey call and marks an unknown key', async () => {
    tallScrollport()
    const getByKey = vi.fn(async (keys: LookupKey[], _options?: unknown) => {
      return keys
        .filter((key) => key !== 'k0')
        .map((key) => ({ key, values: { name: `Label ${key}` } }))
    })
    const source: SchemaDataSource = {
      id: 'suppliers',
      label: 'Suppliers',
      async listColumns() {
        return []
      },
      async search() {
        return { rows: [] }
      },
      getByKey,
    }
    const rows = Array.from({ length: 500 }, (_, index) => ({ id: String(index), supplier: `k${index % 120}` }))
    render(<SchemaGrid dataSchema={gridSchema(true)} layout={layout('name')} rows={rows} dataSources={[source]} label="Suppliers" />)
    expect((await screen.findAllByText('Label k1')).length).toBeGreaterThan(0)
    expect(screen.getAllByText((_, element) => element?.textContent === 'k0 not found').length).toBeGreaterThan(0)
    expect(getByKey).toHaveBeenCalledTimes(1)
    const keys = getByKey.mock.calls[0]?.[0] ?? []
    expect(new Set(keys).size).toBe(120)
    expect(getByKey.mock.calls[0]?.[1]).toMatchObject({ valueColumn: 'code', columns: ['name'] })
  })

  it('keeps the stored key and shows the renamed label', async () => {
    const rows = [{ id: '1', supplier: 'NWG-001' }]
    function source(label: string): SchemaDataSource {
      return {
        id: 'suppliers',
        label: 'Suppliers',
        async listColumns() {
          return []
        },
        async search() {
          return { rows: [] }
        },
        async getByKey(keys) {
          return keys.map((key) => ({ key, values: { name: label } }))
        },
      }
    }
    const view = render(
      <SchemaGrid dataSchema={gridSchema(true)} layout={layout('name')} rows={rows} dataSources={[source('Northwind Glass')]} label="Suppliers" />,
    )
    expect(await screen.findByText('Northwind Glass')).toBeTruthy()
    expect(rows[0]?.supplier).toBe('NWG-001')
    view.rerender(
      <SchemaGrid dataSchema={gridSchema(true)} layout={layout('name')} rows={rows} dataSources={[source('Northwind Renamed')]} label="Suppliers" />,
    )
    expect(await screen.findByText('Northwind Renamed')).toBeTruthy()
    expect(rows[0]?.supplier).toBe('NWG-001')
  })

  it('#159 TC1 a search finds a lookup label that loaded after the first keystroke', async () => {
    const user = userEvent.setup()
    let sendLabels = () => {}
    const labelsSent = new Promise<void>((resolve) => {
      sendLabels = resolve
    })
    const source: SchemaDataSource = {
      id: 'suppliers',
      label: 'Suppliers',
      async listColumns() {
        return []
      },
      async search() {
        return { rows: [] }
      },
      async getByKey(keys) {
        await labelsSent
        return keys.map((key) => ({ key, values: { name: 'Northwind Glass' } }))
      },
    }
    const rows = [{ id: '1', supplier: 'NWG-001' }]
    render(<SchemaGrid dataSchema={gridSchema(true)} layout={layout('name')} rows={rows} dataSources={[source]} label="Suppliers" />)
    const search = screen.getByRole('searchbox', { name: 'Search loaded rows' })
    await user.type(search, 'northwind')
    expect(screen.getByText(/No rows match filters/)).toBeTruthy()
    await user.clear(search)
    sendLabels()
    expect(await screen.findByText('Northwind Glass')).toBeTruthy()
    await user.type(search, 'northwind')
    expect(screen.getByText('Northwind Glass')).toBeTruthy()
  })

  it('does not guess a label when labelColumn or the lookup source is absent', () => {
    const getByKey = vi.fn(async () => [{ key: 'NWG-001', values: { name: 'Northwind Glass' } }])
    const source: SchemaDataSource = {
      id: 'suppliers',
      label: 'Suppliers',
      async listColumns() {
        return []
      },
      async search() {
        return { rows: [] }
      },
      getByKey,
    }
    const rows = [{ id: '1', supplier: 'NWG-001' }]
    const { rerender } = render(
      <SchemaGrid dataSchema={gridSchema(true)} layout={layout()} rows={rows} dataSources={[source]} label="Suppliers" />,
    )
    expect(screen.getByText('Lookup not configured')).toBeTruthy()
    expect(getByKey).not.toHaveBeenCalled()
    rerender(<SchemaGrid dataSchema={gridSchema(false)} layout={layout('name')} rows={rows} dataSources={[source]} label="Suppliers" />)
    expect(screen.getByRole('alert').textContent).toContain('Lookup display needs a lookup field')
    expect(screen.queryByText('Northwind Glass')).toBeNull()
    expect(getByKey).not.toHaveBeenCalled()
  })
})
