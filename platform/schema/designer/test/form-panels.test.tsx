// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest'
import { decimalPattern, type SchemaDataSource } from '@loomtiq/schema-core'
import { choose, chooseOwn } from './choose.js'
import { FormDesigner } from '../src/form.js'
import { addField, blankDocument, setLookupSettings } from '../src/mutate.js'
import type { DesignerDoc, FormDesignerProps } from '../src/types.js'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

type Doc = { dataSchema: { properties: Record<string, Record<string, unknown>>; required?: string[] }; uiSchema: Record<string, Record<string, unknown>> }

function lastDoc(onChange: Mock): Doc {
  return onChange.mock.calls.at(-1)?.[0] as Doc
}

function build(...inputs: Parameters<typeof addField>[1][]): DesignerDoc {
  return inputs.reduce((doc, input) => {
    const result = addField(doc, input)
    if (!result.ok) throw new Error(result.message)
    return result.doc
  }, blankDocument())
}

function source(id: string, label: string, overrides: Partial<SchemaDataSource> = {}): SchemaDataSource {
  return {
    id,
    label,
    async listColumns() {
      return [
        { name: 'code', type: 'string', key: true },
        { name: 'name', type: 'string' },
        { name: 'origin', type: 'string' },
        { name: 'weight', type: 'number' },
      ]
    },
    async search() {
      return { rows: [{ key: 'RIR', values: { name: 'Rhode Island Red' } }, { key: 'LEG', values: {} }] }
    },
    async getByKey() {
      return []
    },
    ...overrides,
  }
}

async function addFromPalette(name: string, type: string, fill?: () => void | Promise<void>) {
  fireEvent.change(screen.getByLabelText('Field name'), { target: { value: name } })
  await choose('Field type', type)
  await fill?.()
  fireEvent.click(screen.getByRole('button', { name: 'Add field' }))
}

describe('palette', () => {
  it('adds select, money, decimal, lookup, line-item, and host preset fields', async () => {
    const onChange = vi.fn()
    const props: FormDesignerProps = {
      defaultValue: blankDocument(),
      onChange,
      dataSources: [source('dataset:grades', 'Grades')],
      palette: {
        hide: ['url'],
        fieldTypes: [
          { name: 'tagNumber', label: 'Tag number', preset: { base: 'string', pattern: '^T[0-9]+$' } },
          { name: 'pieceCount', label: 'Piece count', preset: { base: 'integer' } },
          { name: 'layWeight', label: 'Lay weight', preset: { base: 'number' } },
          { name: 'organic', label: 'Organic', preset: { base: 'boolean' } },
        ],
      },
    }
    render(<FormDesigner {...props} />)
    await screen.findByLabelText('Field name')

    await addFromPalette('line', 'select', () => {
      fireEvent.change(screen.getByLabelText('Allowed values'), { target: { value: 'North, South, ' } })
    })
    await addFromPalette('price', 'money')
    expect(await screen.findByRole('alert')).toHaveTextContent('Money needs a currency code from the currency table')
    fireEvent.change(screen.getByLabelText('Currency'), { target: { value: ' USD ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add field' }))
    await addFromPalette('yarnKg', 'decimal', () => {
      fireEvent.change(screen.getByLabelText('Decimal places'), { target: { value: '3' } })
    })
    await addFromPalette('grade', 'lookup', () => {
      fireEvent.change(screen.getByLabelText('Value column'), { target: { value: 'code' } })
      fireEvent.change(screen.getByLabelText('Label column'), { target: { value: 'name' } })
    })
    await addFromPalette('yarnLines', 'lines', () => {
      fireEvent.change(screen.getByLabelText('Column name'), { target: { value: 'sku' } })
    })
    await addFromPalette('tag', 'Tag number')
    await addFromPalette('pieces', 'Piece count')
    await addFromPalette('layKg', 'Lay weight')
    await addFromPalette('organic', 'Organic')

    await waitFor(() => expect(Object.keys(lastDoc(onChange).dataSchema.properties)).toHaveLength(9))
    const properties = lastDoc(onChange).dataSchema.properties
    expect(properties.line).toEqual({ type: 'string', enum: ['North', 'South'] })
    expect(properties.price).toEqual({ type: 'string', pattern: decimalPattern(2), 'x-loomtiq': { type: 'money', currency: 'USD', scale: 2 } })
    expect(properties.yarnKg).toEqual({ type: 'string', pattern: decimalPattern(3), 'x-loomtiq': { type: 'decimal', scale: 3 } })
    expect(properties.grade).toEqual({ type: 'string', 'x-loomtiq': { lookup: { source: 'dataset:grades', valueColumn: 'code' } } })
    expect(properties.yarnLines?.items).toEqual({ type: 'object', additionalProperties: false, properties: { sku: { type: 'string', title: 'sku' } } })
    expect(properties.tag).toEqual({ type: 'string', pattern: '^T[0-9]+$' })
    expect(properties.pieces).toEqual({ type: 'integer' })
    expect(properties.layKg).toEqual({ type: 'number' })
    expect(properties.organic).toEqual({ type: 'boolean' })

    fireEvent.mouseDown(screen.getByLabelText('Field type').closest('.ant-select')?.querySelector('.ant-select-selector') ?? screen.getByLabelText('Field type'))
    const offered = [...document.querySelectorAll('.ant-select-item-option')].map((node) => node.getAttribute('title'))
    expect(offered).toContain('email')
    expect(offered).not.toContain('url')
  })

  it('does not offer a lookup when the host has no data source', async () => {
    render(<FormDesigner defaultValue={blankDocument()} />)
    fireEvent.change(await screen.findByLabelText('Field name'), { target: { value: 'grade' } })
    await choose('Field type', 'lookup')
    expect(screen.getByText('No data source is available')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Add field' })).toBeDisabled()
  })
})

describe('properties panel', () => {
  const widgets: NonNullable<FormDesignerProps['widgets']> = {
    tagPicker: { label: 'Tag picker', appliesTo: ['string'], component: () => null },
    starRating: { label: 'Star rating', appliesTo: ['string'], component: () => null, rjsfName: true },
  }

  it('writes required, read-only, limits, widget, display, span, and visibility, then deletes a field', async () => {
    const onChange = vi.fn()
    const doc = build(
      { type: 'text', name: 'line', title: 'Line' },
      { type: 'number', name: 'weight', title: 'Weight' },
      { type: 'lines', name: 'yarn', title: 'Yarn', lineColumn: 'sku' },
    )
    render(<FormDesigner defaultValue={doc} onChange={onChange} widgets={widgets} />)
    fireEvent.click((await screen.findAllByRole('button', { name: 'Line' }))[0]!)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Required' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Read-only' }))
    fireEvent.blur(screen.getByLabelText('Max length'), { target: { value: '12' } })
    fireEvent.blur(screen.getByLabelText('Pattern'), { target: { value: '^[A-Z]' } })
    await choose(/^Widget/, 'Tag picker')
    await choose(/^Span/, '3')
    await choose(/Visible when/, 'Weight')
    await waitFor(() => {
      const current = lastDoc(onChange)
      expect(current.dataSchema.required).toEqual(['line'])
      expect(current.dataSchema.properties.line).toEqual({ type: 'string', title: 'Line', readOnly: true, maxLength: 12, pattern: '^[A-Z]' })
      expect(current.uiSchema.line).toEqual({ 'ui:loomtiq': { widget: 'tagPicker', span: 3, visibleWhen: { pointer: '/weight', op: 'filled' } } })
    })

    await choose(/^Widget/, 'Star rating')
    await choose(/Visible when/, 'Always')
    fireEvent.blur(screen.getByLabelText('Pattern'), { target: { value: '' } })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Required' }))
    await waitFor(() => {
      const current = lastDoc(onChange)
      expect(current.dataSchema.required).toBeUndefined()
      expect(current.dataSchema.properties.line?.pattern).toBeUndefined()
      expect(current.uiSchema.line).toEqual({ 'ui:widget': 'starRating', 'ui:loomtiq': { span: 3 } })
    })

    fireEvent.click(screen.getAllByRole('button', { name: 'Weight' })[0]!)
    await choose(/^Display/, 'number')
    await waitFor(() => expect(lastDoc(onChange).uiSchema.weight).toEqual({ 'ui:loomtiq': { display: 'number' } }))
    await chooseOwn(/^Display/, 'Default')
    await waitFor(() => expect(lastDoc(onChange).uiSchema.weight).toEqual({}))

    fireEvent.click(screen.getAllByRole('button', { name: 'Yarn' })[0]!)
    fireEvent.blur(screen.getByLabelText('Max rows'), { target: { value: '50' } })
    await waitFor(() => expect(lastDoc(onChange).dataSchema.properties.yarn?.maxItems).toBe(50))
    fireEvent.click(screen.getByRole('button', { name: 'Delete field' }))
    await waitFor(() => expect(lastDoc(onChange).dataSchema.properties.yarn).toBeUndefined())
    expect(screen.getByText('Select a field')).toBeTruthy()
  })

  it('selects the field a warning names and undoes and redoes from the keyboard', async () => {
    const onChange = vi.fn()
    const doc = build({ type: 'email', name: 'contact', title: 'Contact email' })
    render(<FormDesigner defaultValue={doc} onChange={onChange} audience="public" />)
    fireEvent.click(await screen.findByRole('button', { name: 'A public form has an email field and no host-side verification note' }))
    expect(screen.getByRole('heading', { name: 'Contact email' })).toBeTruthy()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Required' }))
    await waitFor(() => expect(lastDoc(onChange).dataSchema.required).toEqual(['contact']))
    const region = screen.getByRole('region', { name: 'Form designer' })
    fireEvent.keyDown(region, { key: 'z', ctrlKey: true })
    await waitFor(() => expect(lastDoc(onChange).dataSchema.required).toBeUndefined())
    fireEvent.keyDown(region, { key: 'Z', metaKey: true, shiftKey: true })
    await waitFor(() => expect(lastDoc(onChange).dataSchema.required).toEqual(['contact']))
    fireEvent.keyDown(region, { key: 'y', ctrlKey: true })
    expect(screen.getByRole('button', { name: 'Redo' })).toBeDisabled()
  })
})

describe('lookup panel', () => {
  function gradeDoc(): DesignerDoc {
    const doc = build(
      { type: 'text', name: 'line', title: 'Line' },
      { type: 'lookup', name: 'grade', title: 'Grade', lookup: { source: 'dataset:grades', valueColumn: 'code', labelColumn: 'name' } },
    )
    return doc
  }

  it('edits source, columns, extra columns, dependency, and free text, and previews a search', async () => {
    const onChange = vi.fn()
    const sources = [
      source('dataset:grades', 'Grades', { description: 'Food products' }),
      source('dataset:plants', 'Plants', {
        async listColumns() {
          return [
            { name: 'assembly', type: 'string', key: true },
            { name: 'town', type: 'string' },
          ]
        },
        async search() {
          throw new Error('offline')
        },
      }),
    ]
    render(<FormDesigner defaultValue={gradeDoc()} onChange={onChange} dataSources={sources} />)
    fireEvent.click((await screen.findAllByRole('button', { name: 'Grade' }))[0]!)
    await choose('Value column', 'name')
    await waitFor(() => expect(lastDoc(onChange).uiSchema.grade?.['ui:loomtiq']).toMatchObject({ valueColumn: 'name' }))
    await choose('Value column', 'code')
    await waitFor(() => expect(screen.getByRole('checkbox', { name: 'origin' })).toBeTruthy())
    fireEvent.click(screen.getByRole('checkbox', { name: 'origin' }))
    await waitFor(() => expect(lastDoc(onChange).uiSchema.grade?.['ui:loomtiq']).toMatchObject({ extraColumns: ['origin'] }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'origin' }))
    await waitFor(() => expect(lastDoc(onChange).uiSchema.grade?.['ui:loomtiq']).not.toHaveProperty('extraColumns'))
    await choose('Depends on', 'Line')
    await waitFor(() => expect(lastDoc(onChange).uiSchema.grade?.['ui:loomtiq']).toMatchObject({ filter: { column: 'code', fromPointer: '/line' } }))
    await chooseOwn('Filter column', 'origin')
    await waitFor(() => expect(lastDoc(onChange).dataSchema.properties.grade?.['x-loomtiq']).toEqual({
      lookup: { source: 'dataset:grades', valueColumn: 'code', filter: { column: 'origin', fromPointer: '/line' } },
    }))
    await choose('Depends on', 'None')
    fireEvent.click(screen.getByRole('checkbox', { name: 'Allow free text' }))
    await waitFor(() => {
      const lmtq = lastDoc(onChange).uiSchema.grade?.['ui:loomtiq']
      expect(lmtq).not.toHaveProperty('filter')
      expect(lmtq).toMatchObject({ allowFreeText: true })
    })
    fireEvent.click(screen.getByRole('button', { name: 'Preview search' }))
    expect(await screen.findByText('Rhode Island Red, LEG')).toBeTruthy()

    await choose('Data source', 'Plants')
    await waitFor(() => expect(lastDoc(onChange).uiSchema.grade?.['ui:loomtiq']).toMatchObject({ source: 'dataset:plants', valueColumn: 'code' }))
    fireEvent.click(screen.getByRole('button', { name: 'Preview search' }))
    expect(await screen.findByText("Couldn't load choices")).toBeTruthy()
    expect(screen.queryByText('Rhode Island Red, LEG')).toBeNull()
  })

  it('warns when the source columns do not load and when no source is registered', async () => {
    const broken = source('dataset:grades', 'Grades', {
      async listColumns() {
        throw new Error('offline')
      },
    })
    const first = render(<FormDesigner defaultValue={gradeDoc()} dataSources={[broken]} />)
    fireEvent.click((await screen.findAllByRole('button', { name: 'Grade' }))[0]!)
    expect(await screen.findByText("Couldn't load columns")).toBeTruthy()
    first.unmount()

    render(<FormDesigner defaultValue={gradeDoc()} />)
    fireEvent.click((await screen.findAllByRole('button', { name: 'Grade' }))[0]!)
    expect(screen.getByText('No data source is available')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Preview search' })).toBeDisabled()
  })

  it('reads a stored filter and page size and stops at four extra columns', async () => {
    const stored = setLookupSettings(gradeDoc(), '/grade', {
      source: 'dataset:grades',
      valueColumn: 'code',
      labelColumn: 'name',
      extraColumns: ['origin', 'assembly', 'batch', 'colour'],
      pageSize: 50,
      filter: { column: 'origin', fromPointer: '/line' },
    })
    if (!stored.ok) throw new Error(stored.message)
    render(<FormDesigner defaultValue={stored.doc} dataSources={[source('dataset:grades', 'Grades')]} />)
    fireEvent.click((await screen.findAllByRole('button', { name: 'Grade' }))[0]!)
    expect(await screen.findByRole('checkbox', { name: 'origin' })).toBeChecked()
    const weight = screen.getByRole('checkbox', { name: 'weight' })
    expect(weight).not.toBeChecked()
    expect(weight).toBeDisabled()
    expect(within(screen.getByRole('group', { name: 'Extra dropdown columns' })).getAllByRole('checkbox')).toHaveLength(2)
    expect(screen.getByText('Filter column')).toBeTruthy()
    expect(screen.getByLabelText('Filter column').closest('.ant-select')?.textContent).toBe('origin')
    expect(screen.getByLabelText('Dropdown size').closest('.ant-select')?.textContent).toBe('50')
  })
})

describe('import, export, and save', () => {
  it('applies a valid import, reports a save that fails without an Error, and exports both documents', async () => {
    const onChange = vi.fn()
    const onSave = vi.fn(() => Promise.reject('disk'))
    render(<FormDesigner defaultValue={blankDocument()} onChange={onChange} onSave={onSave} />)
    const incoming = build({ type: 'text', name: 'line', title: 'Line' })
    fireEvent.change(await screen.findByLabelText('Import definition'), { target: { value: JSON.stringify(incoming) } })
    fireEvent.click(screen.getByRole('button', { name: 'Import definition' }))
    await waitFor(() => expect(lastDoc(onChange).dataSchema.properties.line).toEqual({ type: 'string', title: 'Line' }))
    fireEvent.change(screen.getByLabelText('schema.json'), { target: { value: JSON.stringify(incoming.dataSchema) } })
    fireEvent.change(screen.getByLabelText('uiSchema.json'), { target: { value: '[' } })
    fireEvent.click(screen.getByRole('button', { name: 'Import schema and UI schema' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Import is not JSON')
    expect(Object.keys(lastDoc(onChange).dataSchema.properties)).toEqual(['line'])
    const pair = build({ type: 'number', name: 'weight', title: 'Weight' })
    fireEvent.change(screen.getByLabelText('schema.json'), { target: { value: JSON.stringify(pair.dataSchema) } })
    fireEvent.change(screen.getByLabelText('uiSchema.json'), { target: { value: JSON.stringify(pair.uiSchema) } })
    fireEvent.click(screen.getByRole('button', { name: 'Import schema and UI schema' }))
    await waitFor(() => expect(Object.keys(lastDoc(onChange).dataSchema.properties)).toEqual(['weight']))
    expect(screen.queryByRole('alert')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Export schema and UI schema' }))
    const output = document.querySelector('.lmtq-designer-output')?.textContent ?? ''
    expect(output).toContain('"weight"')
    expect(output).toContain('"ui:order"')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save draft' })).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Save failed')
  })
})
