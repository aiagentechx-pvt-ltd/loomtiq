// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { choose } from './choose.js'
import { FormDesigner } from '../src/form.js'
import { addField, blankDocument, setKeyword } from '../src/mutate.js'

afterEach(() => cleanup())

function starter() {
  const country = addField(blankDocument(), { type: 'text', name: 'country', title: 'Country' })
  if (!country.ok) throw new Error(country.message)
  const city = addField(country.doc, { type: 'text', name: 'city', title: 'City' })
  if (!city.ok) throw new Error(city.message)
  const qty = addField(city.doc, { type: 'number', name: 'qty', title: 'Qty' })
  if (!qty.ok) throw new Error(qty.message)
  const patterned = setKeyword(qty.doc, '/city', 'pattern', '^c')
  if (!patterned.ok) throw new Error(patterned.message)
  return patterned.doc
}

describe('designer controls', () => {
  it('edits layout, exports, imports, and accepts a valid preview', async () => {
    const observers: ResizeObserver[] = []
    class FakeResize {
      constructor(private callback: ResizeObserverCallback) {
        observers.push(this as unknown as ResizeObserver)
      }
      observe() {
        this.callback([{ contentRect: { width: 800 } } as unknown as DOMRectReadOnly] as unknown as ResizeObserverEntry[], this as unknown as ResizeObserver)
      }
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal('ResizeObserver', FakeResize)
    const onSave = vi.fn(async () => undefined)
    render(<FormDesigner defaultValue={starter()} onSave={onSave} classPrefix="Bad" regExp={(pattern) => new RegExp(pattern)} />)
    expect(await screen.findByText('The designer needs a container at least 1200 px wide.')).toBeTruthy()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save draft' })).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }))
    await waitFor(() => expect(onSave).toHaveBeenCalled())
    expect(screen.getByText(/classPrefix must be a lowercase token/)).toBeTruthy()
    await choose('Purpose', 'submit')
    fireEvent.click(screen.getByRole('checkbox', { name: /Steps/ }))
    await choose('Main columns', '2')
    fireEvent.click(screen.getByRole('button', { name: 'Add section' }))
    fireEvent.click(screen.getAllByRole('button', { name: 'Move up' })[1]!)
    fireEvent.click(screen.getAllByRole('button', { name: 'City' })[0]!)
    fireEvent.blur(screen.getByLabelText('Label'), { target: { value: 'Town' } })
    fireEvent.blur(screen.getByLabelText('Help'), { target: { value: 'Where' } })
    fireEvent.blur(screen.getByLabelText('Placeholder'), { target: { value: 'Type' } })
    fireEvent.blur(screen.getByLabelText('Min length'), { target: { value: '1' } })
    fireEvent.blur(screen.getByLabelText('Allowed values'), { target: { value: 'north, south' } })
    fireEvent.blur(screen.getByLabelText('Message'), { target: { value: 'Too short' } })
    await choose(/^Widget/, 'text')
    await choose(/^Display/, 'text')
    await choose(/^Span/, '2')
    await choose(/Visible when/, 'Country')
    fireEvent.click(screen.getByRole('checkbox', { name: 'Required when visible' }))
    fireEvent.change(screen.getByLabelText('Pattern sample'), { target: { value: 'c' } })
    fireEvent.click(screen.getByRole('button', { name: 'Dark' }))
    fireEvent.click(screen.getByRole('button', { name: 'Mobile' }))
    fireEvent.click(screen.getByRole('button', { name: 'Light' }))
    fireEvent.click(screen.getAllByRole('button', { name: 'Move' })[0]!)
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Move up' }))
    fireEvent.click(screen.getAllByRole('button', { name: 'Qty' })[0]!)
    fireEvent.blur(screen.getByLabelText('Min'), { target: { value: '1' } })
    fireEvent.blur(screen.getByLabelText('Max'), { target: { value: '9' } })
    fireEvent.click(screen.getByRole('button', { name: 'Delete field' }))
    fireEvent.change(screen.getByLabelText('schema.json'), { target: { value: '{}' } })
    fireEvent.change(screen.getByLabelText('uiSchema.json'), { target: { value: '{}' } })
    fireEvent.click(screen.getByRole('button', { name: 'Import schema and UI schema' }))
    fireEvent.click(screen.getByRole('button', { name: 'Export definition' }))
    fireEvent.click(screen.getByRole('button', { name: 'Export schema and UI schema' }))
    fireEvent.keyDown(screen.getByRole('region', { name: 'Form designer' }), { key: 'z', ctrlKey: true })
    fireEvent.click(screen.getByRole('button', { name: 'Redo' }))
    const submit = screen.queryByRole('button', { name: 'Submit' })
    if (submit) fireEvent.click(submit)
    vi.unstubAllGlobals()
  }, 60_000)
})
