import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { FormDesigner } from '../src/form.js'
import { GridDesigner } from '../src/grid.js'
import { blankDocument, blankGrid } from '../src/index.js'

describe('server import', () => {
  it('imports the designers without window and renders placeholders', () => {
    expect('window' in globalThis).toBe(false)
    const form = renderToStaticMarkup(<FormDesigner defaultValue={blankDocument()} />)
    const grid = renderToStaticMarkup(<GridDesigner defaultValue={blankGrid()} />)
    expect(form).toContain('Designer loading')
    expect(form.includes('style=')).toBe(false)
    expect(grid).toContain('Designer loading')
    expect(grid.includes('style=')).toBe(false)
  })
})