// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FormDesigner } from '../src/form.js'
import { addField, addSection, blankDocument } from '../src/mutate.js'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  Reflect.deleteProperty(document, 'scrollingElement')
})

function twoFields() {
  const country = addField(blankDocument(), { type: 'text', name: 'country', title: 'Country' })
  if (!country.ok) throw new Error(country.message)
  const city = addField(country.doc, { type: 'text', name: 'city', title: 'City' })
  if (!city.ok) throw new Error(city.message)
  return city.doc
}

function fieldOrder() {
  const section = document.querySelector('section[data-lmtq-sort="s_main"]')
  if (!section) throw new Error('missing section')
  return [...section.querySelectorAll('li[data-lmtq-sort]')].map((node) => node.getAttribute('data-lmtq-sort'))
}

function layoutSortables() {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const id = this.getAttribute('data-lmtq-sort')
    const index = id === '/country' || id === 's_main' ? 0 : id === '/city' || id === 's_2' ? 1 : -1
    if (index < 0) return new DOMRect(0, 0, 0, 0)
    return new DOMRect(0, index * 80, 240, 48)
  })
}

describe('designer drag and drop', () => {
  it('moves a field when the pointer drags it onto another field', async () => {
    layoutSortables()
    render(<FormDesigner defaultValue={twoFields()} />)
    const handle = await screen.findByRole('button', { name: 'Drag Country' })
    expect(fieldOrder()).toEqual(['/country', '/city'])
    const pointer = { pointerId: 1, button: 0, isPrimary: true, buttons: 1 }
    fireEvent.pointerDown(handle, { ...pointer, clientX: 20, clientY: 20 })
    fireEvent.pointerMove(document, { ...pointer, clientX: 20, clientY: 40 })
    fireEvent.pointerMove(document, { ...pointer, clientX: 20, clientY: 140 })
    fireEvent.pointerUp(document, { ...pointer, clientX: 20, clientY: 140 })
    await waitFor(() => expect(fieldOrder()).toEqual(['/city', '/country']))
  })

  it('moves a field down from the keyboard sensor and the Move menu', async () => {
    layoutSortables()
    const base = twoFields()
    const section = addSection(base, 'Other')
    if (!section.ok) throw new Error(section.message)
    render(<FormDesigner defaultValue={section.doc} />)
    Object.defineProperty(document, 'scrollingElement', { configurable: true, get: () => null })
    const handle = await screen.findByRole('button', { name: 'Drag Country' })
    handle.focus()
    fireEvent.keyDown(handle, { code: 'Space', key: ' ' })
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowDown', bubbles: true, cancelable: true }))
    })
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', bubbles: true, cancelable: true }))
    })
    await waitFor(() => expect(fieldOrder()).toEqual(['/city', '/country']))
    fireEvent.click(screen.getAllByRole('button', { name: 'Move' })[0]!)
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Move Other' }))
    await waitFor(() => {
      const other = document.querySelector('section[data-lmtq-sort="s_2"]')
      expect(other?.querySelector('li[data-lmtq-sort]')?.getAttribute('data-lmtq-sort')).toBe('/city')
    })
  })
})
