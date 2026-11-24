// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { GridDesigner } from '../src/grid.js'
import { blankGrid, placeColumn, type GridDesignerDoc } from '../src/index.js'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  Reflect.deleteProperty(document, 'scrollingElement')
})

function twoColumns(): GridDesignerDoc {
  const doc = blankGrid()
  const properties = doc.dataSchema.properties as Record<string, unknown>
  properties.country = { type: 'string', title: 'Country' }
  properties.city = { type: 'string', title: 'City' }
  const country = placeColumn(doc, '/country')
  if (!country.ok) throw new Error(country.message)
  const city = placeColumn(country.doc, '/city')
  if (!city.ok) throw new Error(city.message)
  return city.doc
}

function order() {
  return [...document.querySelectorAll('li[data-lmtq-sort]')].map((node) => node.textContent ?? '')
}

describe('grid column drag', () => {
  it('moves a column when the pointer drags it onto another column', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const id = this.getAttribute('data-lmtq-sort')
      const index = id?.endsWith('country') ? 0 : id?.endsWith('city') ? 1 : -1
      if (index < 0) return new DOMRect(0, 0, 0, 0)
      return new DOMRect(0, index * 80, 240, 48)
    })
    render(<GridDesigner defaultValue={twoColumns()} />)
    const handle = await screen.findByRole('button', { name: 'Drag Country' })
    expect(order()[0]).toContain('Country')
    const pointer = { pointerId: 1, button: 0, isPrimary: true, buttons: 1 }
    fireEvent.pointerDown(handle, { ...pointer, clientX: 20, clientY: 20 })
    fireEvent.pointerMove(document, { ...pointer, clientX: 20, clientY: 40 })
    fireEvent.pointerMove(document, { ...pointer, clientX: 20, clientY: 140 })
    fireEvent.pointerUp(document, { ...pointer, clientX: 20, clientY: 140 })
    await waitFor(() => expect(order()[0]).toContain('City'))
  })

  it('moves a column down from the keyboard sensor', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const id = this.getAttribute('data-lmtq-sort')
      const index = id?.endsWith('country') ? 0 : id?.endsWith('city') ? 1 : -1
      if (index < 0) return new DOMRect(0, 0, 0, 0)
      return new DOMRect(0, index * 80, 240, 48)
    })
    Object.defineProperty(document, 'scrollingElement', { configurable: true, get: () => null })
    render(<GridDesigner defaultValue={twoColumns()} />)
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
    await waitFor(() => expect(order()[0]).toContain('City'))
  })
})
