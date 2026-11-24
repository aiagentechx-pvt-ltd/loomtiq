// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { choose } from './choose.js'
import { FormDesigner } from '../src/form.js'
import { GridDesigner } from '../src/grid.js'
import { blankDocument, blankGrid, placeColumn, type GridDesignerDoc } from '../src/index.js'

afterEach(() => cleanup())

function schemaDoc(): GridDesignerDoc {
  const doc = blankGrid()
  const properties = doc.dataSchema.properties as Record<string, unknown>
  properties.city = { type: 'string', title: 'City', enum: ['Alpha', 'Beta'] }
  properties.code = { type: 'string', title: 'Code' }
  properties.supplier = { type: 'string', title: 'Supplier', 'x-loomtiq': { lookup: { source: 'dataset:1', valueColumn: 'id' } } }
  properties.qty = { type: 'string', title: 'Qty', pattern: '^-?(0|[1-9][0-9]*)(\\.[0-9]{1,2})?$', 'x-loomtiq': { type: 'money', currency: 'USD', scale: 2 } }
  properties.when = { type: 'string', format: 'date', title: 'When' }
  properties.score = { type: 'number', title: 'Score', minimum: 0, maximum: 1 }
  properties.patterned = { type: 'string', title: 'Patterned', pattern: '^city$' }
  return doc
}

describe('GridDesigner', () => {
  it('renders a placeholder without style attributes until it is mounted', () => {
    const html = renderToStaticMarkup(<GridDesigner defaultValue={schemaDoc()} />)
    expect(html).not.toContain('style=')
    expect(html).toContain('Designer loading')
    expect(html).not.toContain('City')
  })

  it('saves both documents, keeps a rejected save dirty, and round-trips a virtual column', async () => {
    const onChange = vi.fn()
    const onSave = vi.fn(async (_saved: GridDesignerDoc) => {
      throw new Error('disk full')
    })
    const regExp = vi.fn(() => {
      throw new Error('compiled')
    })
    render(
      <GridDesigner
        defaultValue={schemaDoc()}
        onChange={onChange}
        onSave={onSave}
        regExp={regExp}
        virtualColumns={[{ id: '$status', label: 'Status', type: 'string' }]}
        messages={{ save: 'Store draft' }}
      />,
    )
    await waitFor(() => expect(onChange).toHaveBeenCalled())
    const [first, state] = onChange.mock.calls.at(-1) ?? []
    expect(first.dataSchema.properties.patterned.pattern).toBe('^city$')
    expect(first.gridLayout.kind).toBe('grid')
    expect(state.dirty).toBe(false)
    expect(state.valid).toBe(true)
    expect(regExp).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Add Status' })).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: 'Add Status' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add Select' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Store draft' })).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name: 'Store draft' }))
    await waitFor(() => expect(screen.getByText('disk full')).toBeTruthy())
    const saved = onSave.mock.calls[0]?.[0] as { gridLayout: { columns: { pointer: string }[] }; dataSchema: unknown }
    expect(saved.gridLayout.columns.map((column: { pointer: string }) => column.pointer)).toEqual(['$status', '$select'])
    expect(saved.dataSchema).toBeTruthy()
    expect(onChange.mock.calls.at(-1)?.[1].dirty).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Export definition' }))
    const exported = JSON.parse(document.querySelector('.lmtq-designer-output')?.textContent ?? '{}') as {
      gridLayout: { columns: { pointer: string }[] }
    }
    expect(exported.gridLayout.columns.map((column) => column.pointer)).toEqual(['$status', '$select'])
  })

  it('shows import errors and leaves the previous columns in place', async () => {
    const start = placeColumn(schemaDoc(), '/city')
    if (!start.ok) throw new Error(start.message)
    render(<GridDesigner defaultValue={start.doc} />)
    const box = await screen.findByLabelText('Import definition')
    fireEvent.change(box, { target: { value: '{' } })
    fireEvent.click(screen.getByRole('button', { name: 'Import definition' }))
    expect(screen.getByText('Import is not JSON')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'City' })).toBeTruthy()
    fireEvent.change(box, { target: { value: JSON.stringify({ dataSchema: start.doc.dataSchema, gridLayout: { ...start.doc.gridLayout, extra: true } }) } })
    fireEvent.click(screen.getByRole('button', { name: 'Import definition' }))
    expect(screen.getByText(/Unrecognized key/)).toBeTruthy()
    expect(screen.queryByText('Import is not JSON')).toBeNull()
    expect(screen.getByRole('button', { name: 'City' })).toBeTruthy()
  })

  it('reorders from the keyboard, edits colour rules and card fields, and previews sample rows', async () => {
    const onSave = vi.fn(async (_saved: unknown) => undefined)
    render(
      <GridDesigner
        defaultValue={schemaDoc()}
        onSave={onSave}
        virtualColumns={[{ id: 'status', label: 'Bare' }]}
        displayTypes={{ meter: { label: 'Meter', appliesTo: ['number'], component: () => <span>meter</span>, optionsSchema: [{ name: 'caption', label: 'Caption', type: 'string' }] } }}
        audience="public"
      />,
    )
    await screen.findByRole('button', { name: 'Add City' })
    expect(await screen.findByRole('button', { name: /must start with \$/ })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Add Bare' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Add City' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add Code' }))
    fireEvent.click(screen.getAllByRole('button', { name: 'Move' })[0]!)
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Move down' }))
    await waitFor(() => expect(columnTexts()[0]).toContain('Code'))
    expect(columnTexts()[1]).toContain('City')
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(columnTexts()[0]).toContain('City'))
    fireEvent.click(screen.getByRole('button', { name: 'Redo' }))
    await waitFor(() => expect(columnTexts()[0]).toContain('Code'))

    fireEvent.click(screen.getByRole('button', { name: 'City' }))
    await choose('Display type', 'tag')
    fireEvent.click(await screen.findByRole('button', { name: 'Alpha' }))
    await choose('Tone', 'teal')
    fireEvent.change(screen.getByLabelText('Rule label'), { target: { value: 'North' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add colour rule' }))
    expect(screen.getByText('North').closest('li')?.textContent).toContain('teal')

    await choose('Row key', 'City')
    await choose('Card title', 'City')
    fireEvent.click(screen.getByRole('checkbox', { name: 'Code' }))
    await waitFor(() => expect(screen.getByRole('grid', { name: 'Preview' })).toBeTruthy())
    const preview = screen.getByRole('grid', { name: 'Preview' })
    expect(preview.textContent).toContain('sample')
    expect(preview.textContent).toContain('North')
    fireEvent.click(screen.getByRole('button', { name: 'Dark' }))
    expect(screen.getByRole('grid', { name: 'Preview' }).closest('.lmtq-grid')).toHaveAttribute('data-theme', 'dark')
    fireEvent.click(screen.getByRole('button', { name: 'Mobile' }))
    expect(document.querySelector('.lmtq-designer-mobile')).toBeTruthy()

    expect(screen.getByText('A public form contains a lookup field')).toBeTruthy()
    expect(screen.queryByLabelText('Label column')).toBeNull()
  }, 60_000)

  it('formats a preview number with the host locale', async () => {
    const doc = blankGrid()
    const properties = doc.dataSchema.properties as Record<string, unknown>
    properties.qty = { type: 'number', title: 'Qty', minimum: 1000 }
    const placed = placeColumn(doc, '/qty')
    if (!placed.ok) throw new Error(placed.message)
    placed.doc.gridLayout.rowKey = '/qty'
    render(<GridDesigner defaultValue={placed.doc} locale="de-DE" />)
    expect((await screen.findByRole('grid', { name: 'Preview' })).textContent).toContain('1.000')
  })

  it('disables edits when read only and shows only the preview in preview mode', async () => {
    const doc = placeColumn(schemaDoc(), '/city')
    if (!doc.ok) throw new Error(doc.message)
    const withKey = { ...doc.doc, gridLayout: { ...doc.doc.gridLayout, rowKey: '/city' } }
    render(<GridDesigner defaultValue={withKey} mode="readOnly" />)
    expect(await screen.findByRole('button', { name: 'Add Code' })).toBeDisabled()
    expect(screen.getByRole('grid', { name: 'Preview' }).textContent).toContain('Alpha')
    cleanup()
    const { queryByRole, getByRole } = render(<GridDesigner defaultValue={withKey} mode="preview" />)
    expect(await screen.findByRole('grid', { name: 'Preview' })).toBeTruthy()
    expect(queryByRole('button', { name: 'Add Code' })).toBeNull()
    expect(getByRole('grid', { name: 'Preview' }).textContent).toContain('Alpha')
  })

  it('runs beside the form designer and keeps each document', async () => {
    render(
      <>
        <FormDesigner defaultValue={blankDocument()} />
        <GridDesigner defaultValue={schemaDoc()} />
      </>,
    )
    fireEvent.change(await screen.findByLabelText('Field name'), { target: { value: 'city' } })
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'City' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add field' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add Code' }))
    expect(await screen.findByRole('region', { name: 'Form designer' })).toBeTruthy()
    expect(screen.getByRole('region', { name: 'Grid designer' })).toBeTruthy()
    expect(screen.getAllByRole('button', { name: 'City' }).length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: 'Code' })).toBeTruthy()
  })

  it('rejects a host display option that is not a column key', async () => {
    const qty = placeColumn(schemaDoc(), '/qty')
    if (!qty.ok) throw new Error(qty.message)
    const shown = setDisplay(qty.doc, 'currency')
    render(
      <GridDesigner
        defaultValue={shown}
        displayTypes={{
          meter: {
            label: 'Meter',
            appliesTo: ['number', 'string'],
            component: () => <span>meter</span>,
            optionsSchema: [{ name: 'caption', label: 'Caption', type: 'string' }],
          },
        }}
      />,
    )
    fireEvent.click(await screen.findByRole('button', { name: 'Qty' }))
    await choose('Display type', 'meter')
    const caption = await screen.findByLabelText('Caption')
    fireEvent.change(caption, { target: { value: 'hello' } })
    fireEvent.blur(caption)
    expect(await screen.findByText('This option is not a Grid Layout column key')).toBeTruthy()
    expect(document.body.textContent).not.toContain('"caption"')
  })
})

function columnTexts(): string[] {
  return [...document.querySelectorAll('li[data-lmtq-sort]')].map((node) => node.textContent ?? '')
}

function setDisplay(doc: GridDesignerDoc, display: string): GridDesignerDoc {
  const next = structuredClone(doc)
  const column = (next.gridLayout.columns as { display?: string }[])[0]
  if (column) column.display = display
  return next
}

