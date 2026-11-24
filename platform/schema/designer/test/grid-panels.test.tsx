// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest'
import { choose, chooseOwn } from './choose.js'
import { GridDesigner } from '../src/grid.js'
import { blankGrid, placeColumn, setColumnDisplay, setRowKey, type GridDesignerDoc, type GridEdit } from '../src/index.js'

afterEach(() => cleanup())

function unwrap(result: GridEdit): GridDesignerDoc {
  if (!result.ok) throw new Error(result.message)
  return result.doc
}

function batchGrid(): GridDesignerDoc {
  const doc = blankGrid('batches')
  doc.dataSchema.properties = {
    line: { type: 'string', title: 'Line', enum: ['North', 'South'] },
    score: { type: 'number', title: 'Quality score', minimum: 0, maximum: 1 },
    grade: { type: 'string', title: 'Grade', 'x-loomtiq': { lookup: { source: 'dataset:grades', valueColumn: 'code' } } },
  }
  const placed = ['/line', '/score', '/grade', '$age'].reduce(
    (current, pointer) => unwrap(placeColumn(current, pointer, [{ id: '$age', label: 'Age', type: 'integer' }])),
    doc,
  )
  return unwrap(setRowKey(unwrap(setColumnDisplay(placed, 'c_score', 'confidence')), '/line'))
}

type Layout = { columns: Record<string, unknown>[]; card?: Record<string, unknown> }

function lastLayout(onChange: Mock): Layout {
  return (onChange.mock.calls.at(-1)?.[0] as GridDesignerDoc).gridLayout as unknown as Layout
}

function column(layout: Layout, id: string): Record<string, unknown> | undefined {
  return layout.columns.find((item) => item.id === id)
}

function columnOrder(): string[] {
  return [...document.querySelectorAll('li[data-lmtq-sort]')].map((node) => node.getAttribute('data-lmtq-sort') ?? '')
}

describe('grid designer panels', () => {
  it('builds a card, sets and clears confidence thresholds, and renames a column with undo from the keyboard', async () => {
    const onChange = vi.fn()
    render(
      <GridDesigner
        defaultValue={batchGrid()}
        onChange={onChange}
        virtualColumns={[{ id: '$age', label: 'Age', type: 'integer' }]}
        sampleData={[{ line: 'North', score: 0.42, $age: 12 }]}
      />,
    )
    await screen.findByRole('button', { name: 'Line' })

    await choose('Card title', 'Line')
    await waitFor(() => expect(screen.getByLabelText('Card subtitle').closest('.ant-select')).not.toHaveClass('ant-select-disabled'))
    await chooseOwn('Card subtitle', 'Quality score')
    fireEvent.click(screen.getByRole('checkbox', { name: 'Grade' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Age' }))
    await waitFor(() => expect(lastLayout(onChange).card).toEqual({ title: 'c_line', subtitle: 'c_score', fields: ['c_grade', 'c_age'] }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Grade' }))
    await waitFor(() => expect(lastLayout(onChange).card).toEqual({ title: 'c_line', subtitle: 'c_score', fields: ['c_age'] }))
    const preview = screen.getByRole('grid', { name: 'Preview' })
    expect(preview.textContent).toContain('42%')
    expect(preview.textContent).toContain('12')
    await chooseOwn('Card title', 'None')
    await waitFor(() => expect(lastLayout(onChange).card).toBeUndefined())

    fireEvent.click(screen.getByRole('button', { name: 'Quality score' }))
    fireEvent.change(screen.getByLabelText('Low threshold'), { target: { value: '0.3' } })
    fireEvent.change(screen.getByLabelText('Mid threshold'), { target: { value: '0.6' } })
    fireEvent.click(screen.getByRole('button', { name: 'Set thresholds' }))
    await waitFor(() => expect(column(lastLayout(onChange), 'c_score')?.thresholds).toEqual({ low: 0.3, mid: 0.6 }))
    fireEvent.change(screen.getByLabelText('Low threshold'), { target: { value: '0.9' } })
    fireEvent.click(screen.getByRole('button', { name: 'Set thresholds' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('thresholds.low must be less than thresholds.mid')
    fireEvent.change(screen.getByLabelText('Low threshold'), { target: { value: ' ' } })
    fireEvent.change(screen.getByLabelText('Mid threshold'), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Set thresholds' }))
    await waitFor(() => expect(column(lastLayout(onChange), 'c_score')).not.toHaveProperty('thresholds'))

    const label = screen.getByLabelText('Column label')
    fireEvent.change(label, { target: { value: 'Batch quality' } })
    fireEvent.blur(label)
    await waitFor(() => expect(column(lastLayout(onChange), 'c_score')?.label).toBe('Batch quality'))
    const region = screen.getByRole('region', { name: 'Grid designer' })
    fireEvent.keyDown(region, { key: 'z', ctrlKey: true })
    await waitFor(() => expect(column(lastLayout(onChange), 'c_score')?.label).toBe('Quality score'))
    fireEvent.keyDown(region, { key: 'z', ctrlKey: true, shiftKey: true })
    await waitFor(() => expect(column(lastLayout(onChange), 'c_score')?.label).toBe('Batch quality'))
  }, 60_000)

  it('moves a column up from its menu, selects the column a warning names, and imports a layout', async () => {
    const onChange = vi.fn()
    render(<GridDesigner defaultValue={batchGrid()} onChange={onChange} audience="public" virtualColumns={[{ id: '$age', label: 'Age', type: 'integer' }]} />)
    await screen.findByRole('button', { name: 'Line' })
    expect(columnOrder()).toEqual(['c_line', 'c_score', 'c_grade', 'c_age'])
    fireEvent.click(screen.getAllByRole('button', { name: 'Move' })[1]!)
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Move up' }))
    await waitFor(() => expect(columnOrder()).toEqual(['c_score', 'c_line', 'c_grade', 'c_age']))

    fireEvent.click(await screen.findByRole('button', { name: 'A public form contains a lookup field' }))
    expect(screen.getByLabelText('Column label')).toHaveValue('Grade')

    fireEvent.click(screen.getByRole('button', { name: 'Dark' }))
    fireEvent.click(screen.getByRole('button', { name: 'Light' }))
    expect(screen.getByRole('button', { name: 'Light' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('grid', { name: 'Preview' }).closest('.lmtq-grid')).toHaveAttribute('data-theme', 'light')

    const replacement = unwrap(placeColumn(blankGrid('batches'), '$select'))
    replacement.dataSchema.properties = { line: { type: 'string', title: 'Line' } }
    const imported = unwrap(setRowKey(unwrap(placeColumn(replacement, '/line')), '/line'))
    fireEvent.change(screen.getByLabelText('Import definition'), { target: { value: JSON.stringify(imported) } })
    fireEvent.click(screen.getByRole('button', { name: 'Import definition' }))
    await waitFor(() => expect(columnOrder()).toEqual(['c_select', 'c_line']))
    await waitFor(() => expect(lastLayout(onChange).columns.map((item) => item.pointer)).toEqual(['$select', '/line']))
    expect(within(screen.getByRole('region', { name: 'Grid designer' })).queryByRole('alert')).toBeNull()
  }, 60_000)
})
