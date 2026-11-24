// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { choose } from './choose.js'
import { validateDefinition, type SchemaDataSource } from '@loomtiq/schema-core'
import { FormDesigner } from '../src/form.js'
import { GridDesigner } from '../src/grid.js'
import { addField, blankDocument, blankGrid, placeColumn, setColumnLabelColumn, setLookupSettings } from '../src/index.js'

afterEach(() => cleanup())

const source: SchemaDataSource = {
  id: 'dataset:1',
  label: 'Suppliers',
  description: 'Supplier list',
  async listColumns() {
    return [
      { name: 'id', type: 'string', key: true },
      { name: 'name', type: 'string' },
      { name: 'city', type: 'string' },
    ]
  },
  async search() {
    return { rows: [{ key: 'NWG-001', values: { name: 'Northwind Glass', city: 'Riverside' } }] }
  },
  async getByKey() {
    return []
  },
}

describe('lookup designer settings', () => {
  it('writes both lookup blocks together, keeps host keys, and drops a bad import', () => {
    const country = addField(blankDocument(), { type: 'text', name: 'country', title: 'Country' }, { schemaMode: 'free' })
    if (!country.ok) throw new Error(country.message)
    const added = addField(
      country.doc,
      { type: 'lookup', name: 'supplier', title: 'Supplier', lookup: { source: 'dataset:1', valueColumn: 'id', labelColumn: 'name' } },
      { schemaMode: 'free' },
    )
    if (!added.ok) throw new Error(added.message)
    const properties = added.doc.dataSchema.properties as Record<string, Record<string, unknown>>
    properties.supplier!['x-host'] = { keep: true }
    const written = setLookupSettings(added.doc, '/supplier', {
      source: 'dataset:1',
      valueColumn: 'id',
      labelColumn: 'name',
      extraColumns: ['city'],
      pageSize: 25,
      allowFreeText: true,
      filter: { column: 'country', fromPointer: '/country' },
    })
    expect(written.ok).toBe(true)
    if (!written.ok) return
    expect(written.doc.dataSchema.properties).toMatchObject({
      supplier: {
        'x-host': { keep: true },
        'x-loomtiq': { lookup: { source: 'dataset:1', valueColumn: 'id', allowFreeText: true, filter: { column: 'country', fromPointer: '/country' } } },
      },
    })
    const ui = written.doc.uiSchema.supplier as { 'ui:widget'?: string; 'ui:loomtiq': Record<string, unknown> }
    expect(ui['ui:widget']).toBeUndefined()
    expect(ui['ui:loomtiq']).toMatchObject({
      widget: 'dataset-lookup',
      source: 'dataset:1',
      valueColumn: 'id',
      labelColumn: 'name',
      extraColumns: ['city'],
      pageSize: 25,
      allowFreeText: true,
    })
    expect(validateDefinition(written.doc).errors.filter((error) => error.code === 'LOOKUP_MISMATCH')).toEqual([])
    const omitted = setLookupSettings(written.doc, '/supplier', {
      source: 'dataset:1',
      valueColumn: 'id',
      labelColumn: 'name',
      pageSize: 10,
      allowFreeText: false,
    })
    expect(omitted.ok).toBe(true)
    if (!omitted.ok) return
    expect(omitted.doc.uiSchema.supplier).toMatchObject({ 'ui:loomtiq': { widget: 'dataset-lookup' } })
    expect((omitted.doc.uiSchema.supplier as { 'ui:loomtiq': Record<string, unknown> })['ui:loomtiq'].pageSize).toBeUndefined()
    expect((omitted.doc.uiSchema.supplier as { 'ui:loomtiq': Record<string, unknown> })['ui:loomtiq'].allowFreeText).toBeUndefined()
    expect(setLookupSettings(added.doc, '/supplier', { source: 'dataset:1', valueColumn: 'id', labelColumn: 'name', extraColumns: ['a', 'b', 'c', 'd', 'e'] }).ok).toBe(false)
  })

  it('sets the dropdown size from the property panel and previews a search', async () => {
    const added = addField(
      blankDocument(),
      { type: 'lookup', name: 'supplier', title: 'Supplier', lookup: { source: 'dataset:1', valueColumn: 'id', labelColumn: 'name' } },
      { schemaMode: 'free' },
    )
    if (!added.ok) throw new Error(added.message)
    const onChange = vi.fn()
    render(<FormDesigner defaultValue={added.doc} dataSources={[source]} onChange={onChange} />)
    fireEvent.click((await screen.findAllByRole('button', { name: 'Supplier' }))[0]!)
    fireEvent.mouseDown(screen.getByLabelText('Label column'))
    expect(document.querySelector('.ant-select-dropdown')?.textContent).toContain('name')
    fireEvent.change(screen.getByLabelText('Filter sources'), { target: { value: 'zzz' } })
    fireEvent.mouseDown(screen.getByLabelText('Data source'))
    expect(document.querySelector('.ant-select-dropdown')?.textContent ?? '').not.toContain('Suppliers')
    fireEvent.change(screen.getByLabelText('Filter sources'), { target: { value: '' } })
    await choose('Dropdown size', '25')
    await waitFor(() => {
      const doc = onChange.mock.calls.at(-1)?.[0]
      expect(doc.uiSchema.supplier['ui:loomtiq'].pageSize).toBe(25)
      expect(doc.dataSchema.properties.supplier['x-loomtiq'].lookup.pageSize).toBeUndefined()
      expect(doc.dataSchema.properties.supplier['x-loomtiq'].lookup.source).toBe('dataset:1')
      expect(doc.uiSchema.supplier['ui:loomtiq'].source).toBe('dataset:1')
    })
    fireEvent.click(screen.getByRole('button', { name: 'Preview search' }))
    expect(await screen.findByText('Northwind Glass')).toBeTruthy()
  })

  it('writes labelColumn on a lookup column and leaves other column keys in place', () => {
    const doc = blankGrid()
    const properties = doc.dataSchema.properties as Record<string, unknown>
    properties.supplier = { type: 'string', title: 'Supplier', 'x-loomtiq': { lookup: { source: 'dataset:1', valueColumn: 'id' } } }
    const placed = placeColumn(doc, '/supplier')
    expect(placed.ok).toBe(true)
    if (!placed.ok) return
    const column = (placed.doc.gridLayout.columns as Record<string, unknown>[])[0]
    expect(column).not.toHaveProperty('labelColumn')
    if (!column) return
    column['x-host'] = { keep: true }
    const id = String(column.id)
    const named = setColumnLabelColumn(placed.doc, id, 'name')
    expect(named.ok).toBe(true)
    if (!named.ok) return
    const next = (named.doc.gridLayout.columns as Record<string, unknown>[])[0]
    expect(next).toMatchObject({ display: 'lookup', labelColumn: 'name', 'x-host': { keep: true } })
    const cleared = setColumnLabelColumn(named.doc, id, '  ')
    expect(cleared.ok).toBe(true)
    if (!cleared.ok) return
    expect((cleared.doc.gridLayout.columns as Record<string, unknown>[])[0]).not.toHaveProperty('labelColumn')
    expect((cleared.doc.gridLayout.columns as Record<string, unknown>[])[0]).toMatchObject({ 'x-host': { keep: true } })
  })

  it('edits the label column from the grid designer', async () => {
    const doc = blankGrid()
    const properties = doc.dataSchema.properties as Record<string, unknown>
    properties.supplier = { type: 'string', title: 'Supplier', 'x-loomtiq': { lookup: { source: 'dataset:1', valueColumn: 'id' } } }
    const placed = placeColumn(doc, '/supplier')
    if (!placed.ok) throw new Error(placed.message)
    const onChange = vi.fn()
    render(<GridDesigner defaultValue={placed.doc} onChange={onChange} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Supplier' }))
    fireEvent.change(screen.getByLabelText('Label column'), { target: { value: 'name' } })
    fireEvent.blur(screen.getByLabelText('Label column'))
    await waitFor(() => {
      const column = onChange.mock.calls.at(-1)?.[0].gridLayout.columns[0]
      expect(column.labelColumn).toBe('name')
      expect(column.display).toBe('lookup')
    })
  })
})
