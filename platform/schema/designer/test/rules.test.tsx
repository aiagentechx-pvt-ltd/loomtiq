// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FormDesigner } from '../src/form.js'
import { addField, addSection, blankDocument, moveField, setPurpose, setRequired, setSteps } from '../src/mutate.js'

afterEach(() => cleanup())

function cityDoc() {
  const result = addField(blankDocument(), { type: 'text', name: 'city', title: 'City' })
  if (!result.ok) throw new Error(result.message)
  return result.doc
}

describe('designer rules', () => {
  it('tags data and layout settings and writes each one into its document', async () => {
    const onChange = vi.fn()
    render(<FormDesigner defaultValue={cityDoc()} onChange={onChange} />)
    fireEvent.click((await screen.findAllByRole('button', { name: 'City' }))[0]!)
    expect(screen.getAllByText('data').length).toBeGreaterThan(0)
    expect(screen.getAllByText('layout').length).toBeGreaterThan(0)
    expect(screen.getAllByText('extension only').length).toBeGreaterThan(0)
    fireEvent.blur(screen.getByLabelText('Min length'), { target: { value: '2' } })
    fireEvent.blur(screen.getByLabelText('Label'), { target: { value: 'Town' } })
    await waitFor(() => {
      const doc = onChange.mock.calls.at(-1)?.[0]
      expect(doc.dataSchema.properties.city.minLength).toBe(2)
      expect(doc.uiSchema.city['ui:title']).toBe('Town')
    })
  })

  it('disables save while validateDefinition reports an error and focuses that field', async () => {
    const doc = cityDoc()
    doc.uiSchema.city = { ...(doc.uiSchema.city as Record<string, unknown>), 'ui:widget': 'supplierPicker' }
    render(<FormDesigner defaultValue={doc} />)
    const problem = await screen.findByRole('button', { name: 'Widget "supplierPicker" is not available' })
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled()
    expect(screen.getByText('Select a field')).toBeTruthy()
    fireEvent.click(problem)
    expect(screen.getByLabelText('Min length')).toBeTruthy()
    expect(screen.queryByText('Select a field')).toBeNull()
  })

  it('previews an empty record with defaults in submit purpose, then steps and a draft', async () => {
    const city = addField(blankDocument(), { type: 'text', name: 'city', title: 'City' })
    if (!city.ok) throw new Error(city.message)
    const nick = addField(city.doc, { type: 'text', name: 'nick', title: 'Nick' })
    if (!nick.ok) throw new Error(nick.message)
    const properties = nick.doc.dataSchema.properties as Record<string, Record<string, unknown>>
    properties.nick!.default = 'preset'
    const code = addField(nick.doc, { type: 'text', name: 'code', title: 'Code' })
    if (!code.ok) throw new Error(code.message)
    const required = setRequired(code.doc, '/code', true)
    if (!required.ok) throw new Error(required.message)
    const section = addSection(required.doc, 'Other')
    if (!section.ok) throw new Error(section.message)
    const moved = moveField(section.doc, '/code', 's_2', 0)
    if (!moved.ok) throw new Error(moved.message)
    const stepped = setSteps(moved.doc, true)
    if (!stepped.ok) throw new Error(stepped.message)
    const submit = setPurpose(stepped.doc, 'submit')
    if (!submit.ok) throw new Error(submit.message)
    const onSaveDraft = vi.fn()
    const { rerender } = render(<FormDesigner defaultValue={submit.doc} />)
    const preview = await screen.findByRole('form', { name: 'Preview' })
    expect(within(preview).getByLabelText('City')).toHaveValue('')
    expect(within(preview).getByLabelText('Nick')).toHaveValue('preset')
    expect(within(preview).queryByLabelText(/^Code/)).toBeNull()
    expect(screen.getByText('Suggested schema mode: free')).toBeTruthy()
    expect(within(preview).queryByRole('button', { name: 'Save draft' })).toBeNull()
    fireEvent.click(within(preview).getByRole('button', { name: 'Next' }))
    expect(await screen.findByLabelText(/^Code/)).toHaveValue('')
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }))
    expect(await screen.findByRole('button', { name: 'Required' })).toBeTruthy()
    rerender(<FormDesigner defaultValue={submit.doc} onSaveDraft={onSaveDraft} messages={{ steps: 'Stages' }} />)
    expect(screen.getByRole('checkbox', { name: /Stages/ })).toBeChecked()
    expect([...document.querySelectorAll('p')].some((node) => node.textContent === 'Stages')).toBe(true)
    const drafted = screen.getByRole('form', { name: 'Preview' })
    fireEvent.click(within(drafted).getByRole('button', { name: 'Save draft' }))
    expect(onSaveDraft).toHaveBeenCalled()
    cleanup()
    render(<FormDesigner defaultValue={city.doc} hidePurpose />)
    expect(screen.queryByLabelText('Purpose')).toBeNull()
    expect(screen.getByRole('textbox', { name: 'City' })).toHaveValue('sample')
  })

  it('switches the preview among light, dark, mobile, and plain rjsf', async () => {
    render(<FormDesigner defaultValue={cityDoc()} />)
    const preview = await screen.findByRole('form', { name: 'Preview' })
    expect(preview).toHaveAttribute('data-theme', 'light')
    expect(within(preview).getByRole('heading', { name: 'Main' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Dark' }))
    expect(screen.getByRole('form', { name: 'Preview' })).toHaveAttribute('data-theme', 'dark')
    fireEvent.click(screen.getByRole('button', { name: 'Mobile' }))
    expect(document.querySelector('.lmtq-designer-mobile')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Light' }))
    expect(screen.getByRole('form', { name: 'Preview' })).toHaveAttribute('data-theme', 'light')
    fireEvent.click(screen.getByRole('button', { name: 'Plain rjsf view' }))
    expect(within(screen.getByRole('form', { name: 'Preview' })).queryByRole('heading', { name: 'Main' })).toBeNull()
    expect(within(screen.getByRole('form', { name: 'Preview' })).getByRole('heading', { name: 'Form' })).toBeTruthy()
  })

  it('keeps menu styles when the menu is portaled outside the designer root', async () => {
    const portal = document.createElement('div')
    document.body.appendChild(portal)
    render(<FormDesigner defaultValue={cityDoc()} portalContainer={portal} />)
    fireEvent.click((await screen.findAllByRole('button', { name: 'Move' }))[0]!)
    const menu = await screen.findByRole('menu')
    expect(menu.classList.contains('ant-dropdown-menu')).toBe(true)
    expect(portal.contains(menu)).toBe(true)
    portal.remove()
  })
})

describe('React and antd versions', () => {
  it('keeps the renderers on React 19 and antd 6', async () => {
    const { readFileSync } = await import('node:fs')
    const { dirname, join } = await import('node:path')
    const { fileURLToPath } = await import('node:url')
    const root = join(dirname(fileURLToPath(import.meta.url)), '../../../..')
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { dependencies: Record<string, string> }
    expect(pkg.dependencies.react).toMatch(/^19./)
    expect(pkg.dependencies['react-dom']).toMatch(/^19./)
    expect(pkg.dependencies.antd).toMatch(/^6./)
  })
})
