// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { GridDesigner } from '../src/grid.js'
import { blankGrid, placeColumn, type GridDesignerDoc } from '../src/index.js'

afterEach(() => cleanup())

const host = {
  meter: { label: 'Meter', appliesTo: ['number'] as const, component: () => <span>meter</span> },
  pill: { label: 'Pill', appliesTo: ['string'] as const, component: () => <span>pill</span> },
}

describe('display types', () => {
  it('offers each field only the display types legal for it', async () => {
    render(
      <GridDesigner
        defaultValue={placed()}
        displayTypes={host}
        virtualColumns={[
          { id: '$status', label: 'Status' },
          { id: '$age', label: 'Age', type: 'number' },
        ]}
      />,
    )
    await screen.findByRole('button', { name: 'Add Lines' })
    await expectChoices('Title', ['badge', 'link', 'pill', 'tag', 'text'], ['number', 'currency', 'date', 'confidence', 'count', 'lookup', 'meter', 'tags', 'grid'])
    await expectChoices('When', ['badge', 'date', 'link', 'pill', 'tag', 'text'], ['lookup', 'number', 'count', 'meter'])
    await expectChoices('Supplier', ['badge', 'link', 'lookup', 'pill', 'tag', 'text'], ['date', 'count', 'currency', 'meter'])
    await expectChoices('Qty', ['badge', 'meter', 'number', 'tag', 'text'], ['currency', 'confidence', 'date', 'link', 'lookup', 'count', 'pill'])
    await expectChoices('Count', ['badge', 'number', 'tag', 'text'], ['currency', 'meter', 'confidence', 'pill', 'date', 'count'])
    await expectChoices('Score', ['badge', 'confidence', 'meter', 'number', 'tag', 'text'], ['currency', 'date', 'lookup', 'count', 'pill'])
    await expectChoices('Flag', ['badge', 'text'], ['tag', 'pill', 'meter', 'number', 'count', 'lookup', 'date'])
    await expectChoices('Notes', ['count'], ['tags', 'grid', 'text', 'tag', 'pill'])
    await expectChoices('Codes', ['count', 'tags'], ['grid', 'text', 'badge', 'pill'])
    await expectChoices('Lines', ['count', 'grid'], ['tags', 'text', 'tag', 'pill'])
    await expectChoices('Status', ['badge', 'link', 'pill', 'tag', 'text'], ['number', 'currency', 'count', 'date', 'lookup', 'meter'])
    await expectChoices('Age', ['badge', 'meter', 'number', 'tag', 'text'], ['currency', 'confidence', 'pill', 'date', 'lookup', 'count'])
    fireEvent.click(screen.getByRole('button', { name: 'Select' }))
    expect(screen.getByText('Select has no display type')).toBeTruthy()
    expect(screen.queryByLabelText('Display type')).toBeNull()
  }, 60_000)
})

async function expectChoices(label: string, legal: string[], illegal: string[]) {
  fireEvent.click(screen.getByRole('button', { name: label }))
  const select = await screen.findByLabelText('Display type')
  fireEvent.mouseDown(select.closest('.ant-select')?.querySelector('.ant-select-selector') ?? select)
  const offered = await screen.findAllByRole('option').then((nodes) =>
    [...new Set(nodes.map((option) => option.getAttribute('aria-label') ?? option.textContent ?? '').filter((value) => value !== '' && value !== 'Default'))],
  )
  expect(offered.slice().sort()).toEqual(legal.slice().sort())
  for (const name of illegal) expect(offered, name).not.toContain(name)
  for (const name of legal) expect(offered, name).toContain(name)
  fireEvent.keyDown(select, { key: 'Escape' })
}

function placed(): GridDesignerDoc {
  let doc = withSchema()
  for (const pointer of ['/title', '/when', '/supplier', '/qty', '/count', '/score', '/flag', '/notes', '/codes', '/lines', '$status', '$age', '$select']) {
    const result = placeColumn(doc, pointer, [
      { id: '$status', label: 'Status' },
      { id: '$age', label: 'Age', type: 'number' },
    ])
    if (!result.ok) throw new Error(result.message)
    doc = result.doc
  }
  return doc
}

function withSchema(): GridDesignerDoc {
  const doc = blankGrid()
  const properties = doc.dataSchema.properties as Record<string, unknown>
  properties.title = { type: 'string', title: 'Title' }
  properties.when = { type: 'string', format: 'date', title: 'When' }
  properties.supplier = { type: 'string', title: 'Supplier', 'x-loomtiq': { lookup: { source: 'dataset:1', valueColumn: 'id' } } }
  properties.qty = { type: 'number', title: 'Qty' }
  properties.count = { type: 'integer', title: 'Count' }
  properties.score = { type: 'number', title: 'Score', minimum: 0, maximum: 1 }
  properties.flag = { type: 'boolean', title: 'Flag' }
  properties.notes = { type: 'array', title: 'Notes', items: { type: 'string' } }
  properties.codes = { type: 'array', title: 'Codes', items: { type: 'string', enum: ['a', 'b'] } }
  properties.lines = { type: 'array', title: 'Lines', items: { type: 'object', properties: { sku: { type: 'string' } } } }
  return doc
}
