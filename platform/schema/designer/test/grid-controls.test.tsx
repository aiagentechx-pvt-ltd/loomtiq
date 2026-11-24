// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { choose } from './choose.js'
import { MenuPortal } from '../src/chrome.js'
import { GridDesigner } from '../src/grid.js'
import { blankGrid, exportGridJson, placeColumn, type GridDesignerDoc } from '../src/index.js'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function ready(): GridDesignerDoc {
  const doc = blankGrid()
  const properties = doc.dataSchema.properties as Record<string, unknown>
  properties.city = { type: 'string', title: 'City', enum: ['Alpha'] }
  properties.qty = { type: 'string', title: 'Qty', pattern: '^-?(0|[1-9][0-9]*)(\\.[0-9]{1,2})?$', 'x-loomtiq': { type: 'money', currency: 'USD', scale: 2 } }
  properties.when = { type: 'string', format: 'date', title: 'When' }
  properties.score = { type: 'number', title: 'Score', minimum: 0, maximum: 1 }
  properties.box = { type: 'object', title: 'Box', properties: {} }
  let current = doc
  for (const pointer of ['/city', '/qty', '/when', '/score']) {
    const next = placeColumn(current, pointer)
    if (!next.ok) throw new Error(next.message)
    current = next.doc
  }
  current.gridLayout.rowKey = '/city'
  return current
}

describe('grid designer controls', () => {
  it('writes display options, deletes a column, imports a replacement, and warns in a narrow container', async () => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(private readonly callback: ResizeObserverCallback) {}
        observe() {
          this.callback([] as unknown as ResizeObserverEntry[], this)
          this.callback([{ contentRect: { width: 0 } } as ResizeObserverEntry], this)
          this.callback([{ contentRect: { width: 1400 } } as ResizeObserverEntry], this)
          this.callback([{ contentRect: { width: 800 } } as ResizeObserverEntry], this)
        }
        unobserve() {}
        disconnect() {}
      },
    )
    const onSave = vi.fn(async (_saved: unknown) => undefined)
    render(
      <GridDesigner
        defaultValue={ready()}
        onSave={onSave}
        theme="system"
        classPrefix="Bad"
        sampleData={[{ city: 'HostCity' }]}
        audience="public"
      />,
    )
    expect(await screen.findByText('The designer needs a container at least 1200 px wide.')).toBeTruthy()
    expect(screen.getByRole('region', { name: 'Grid designer' })).not.toHaveAttribute('data-theme')
    expect(screen.getByText('classPrefix must be a lowercase token. Styles stay on lmtq-root.')).toBeTruthy()
    expect(screen.getByRole('grid', { name: 'Preview' }).textContent).toContain('HostCity')
    fireEvent.keyDown(screen.getByRole('region', { name: 'Grid designer' }), { key: 'a', ctrlKey: true })
    fireEvent.keyDown(screen.getByRole('region', { name: 'Grid designer' }), { key: 'z', ctrlKey: true, shiftKey: true })

    fireEvent.click(screen.getByRole('button', { name: 'Qty' }))
    await choose('Display type', 'currency')
    commit('Decimals', '2')
    commit('Currency', 'USD')
    commit('Width', '90')
    fireEvent.click(screen.getByRole('checkbox', { name: 'Pin left' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Hidden' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Sortable' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Filterable' }))
    await choose('Align', 'end')

    fireEvent.click(screen.getByRole('button', { name: 'When' }))
    await choose('Display type', 'date')
    await choose('Date style', 'iso')

    fireEvent.click(screen.getByRole('button', { name: 'Score' }))
    await choose('Display type', 'confidence')
    const low = screen.getByRole('textbox', { name: 'Low threshold' })
    const mid = screen.getByRole('textbox', { name: 'Mid threshold' })
    fireEvent.change(low, { target: { value: '0.7' } })
    fireEvent.change(mid, { target: { value: '0.85' } })
    fireEvent.click(screen.getByRole('button', { name: 'Set thresholds' }))

    fireEvent.click(screen.getByRole('button', { name: 'City' }))
    await choose('Display type', 'tag')
    await choose('Tag fallback', 'auto')
    fireEvent.change(screen.getByLabelText('Match'), { target: { value: 'Alpha' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add colour rule' }))
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove colour rule' })[0]!)
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Remove colour rule' })).toBeNull())

    await waitFor(() => expect(screen.getByRole('button', { name: 'Save draft' })).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }))
    await waitFor(() => expect(onSave).toHaveBeenCalled())
    const saved = JSON.stringify(onSave.mock.calls[0]?.[0])
    expect(saved).toContain('"currency":"USD"')
    expect(saved).toContain('"dateStyle":"iso"')
    expect(saved).toContain('"low":0.7')

    fireEvent.click(screen.getByRole('button', { name: 'Delete field' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'City' })).toBeNull())
    fireEvent.change(screen.getByLabelText('Import definition'), { target: { value: exportGridJson(ready()) } })
    fireEvent.click(screen.getByRole('button', { name: 'Import definition' }))
    expect(await screen.findByRole('button', { name: 'City' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /does not set additionalProperties/ }))
  }, 60_000)

  it('ignores undo while read only and portals a menu without a theme attribute', async () => {
    render(<GridDesigner defaultValue={ready()} mode="readOnly" />)
    const before = document.querySelectorAll('li[data-lmtq-sort]').length
    fireEvent.keyDown(screen.getByRole('region', { name: 'Grid designer' }), { key: 'z', ctrlKey: true })
    expect(document.querySelectorAll('li[data-lmtq-sort]').length).toBe(before)
    const portal = document.createElement('div')
    const { container } = render(<MenuPortal target={null}>hidden</MenuPortal>)
    expect(container.textContent).toBe('')
    render(
      <MenuPortal target={portal} theme="system" classPrefix="nope">
        <span>menu</span>
      </MenuPortal>,
    )
    expect(portal.textContent).toBe('menu')
    expect(portal.querySelector('[data-theme]')).toBeNull()
  })
})

function commit(label: string, value: string) {
  const input = screen.getByLabelText(label)
  fireEvent.change(input, { target: { value } })
  fireEvent.blur(input)
}
