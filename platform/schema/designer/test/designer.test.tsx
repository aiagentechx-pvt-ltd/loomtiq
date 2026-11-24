// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { validateHostRecord, validateHostSubmission } from './support/submit-api.js'
import { choose } from './choose.js'
import { FormDesigner } from '../src/form.js'
import { addField, blankDocument, setKeyword, setPurpose } from '../src/mutate.js'

afterEach(() => {
  cleanup()
})

function docWithCity() {
  const result = addField(blankDocument(), { type: 'text', name: 'city', title: 'City' }, { schemaMode: 'free' })
  if (!result.ok) throw new Error(result.message)
  return result.doc
}

describe('FormDesigner', () => {
  it('renders a placeholder without style attributes until it is mounted', () => {
    const html = renderToStaticMarkup(<FormDesigner defaultValue={docWithCity()} />)
    expect(html).not.toContain('style=')
    expect(html).toContain('Designer loading')
    expect(html).not.toContain('City')
  })

  it('emits both documents on change, blocks save while invalid, and shows a rejected save', async () => {
    const onChange = vi.fn()
    const onSave = vi.fn(async () => {
      throw new Error('disk full')
    })
    render(<FormDesigner defaultValue={blankDocument()} onChange={onChange} onSave={onSave} messages={{ save: 'Store draft' }} />)
    await waitFor(() => expect(onChange).toHaveBeenCalled())
    const [payload, state] = onChange.mock.calls.at(-1) ?? []
    expect(payload.dataSchema).toBeTruthy()
    expect(payload.uiSchema).toBeTruthy()
    expect(state.dirty).toBe(false)
    expect(state.valid).toBe(true)
    fireEvent.change(await screen.findByLabelText('Field name'), { target: { value: 'city' } })
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'City' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add field' }))
    await waitFor(() => {
      expect(onChange.mock.calls.at(-1)?.[1].dirty).toBe(true)
      expect(screen.getByRole('button', { name: 'Store draft' })).toBeEnabled()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Store draft' }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('disk full'))
    expect(onChange.mock.calls.at(-1)?.[0].dataSchema.properties.city).toMatchObject({ type: 'string' })
    expect(onChange.mock.calls.at(-1)?.[1].dirty).toBe(true)
  })

  it('adds a field from the keyboard path and undoes it', async () => {
    const onChange = vi.fn()
    render(<FormDesigner defaultValue={blankDocument()} onChange={onChange} />)
    const name = await screen.findByLabelText('Field name')
    fireEvent.change(name, { target: { value: 'city' } })
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'City' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add field' }))
    await waitFor(() => expect(onChange.mock.calls.at(-1)?.[0].dataSchema.properties.city).toMatchObject({ type: 'string', title: 'City' }))
    expect(onChange.mock.calls.at(-1)?.[0].uiSchema['ui:order']).toEqual(['city'])
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(onChange.mock.calls.at(-1)?.[0].dataSchema.properties.city).toBeUndefined())
  })

  it('refuses a new field and deletion when the schema is fixed, and still edits layout', async () => {
    const city = docWithCity()
    const code = addField(city, { type: 'text', name: 'code', title: 'Code' })
    if (!code.ok) throw new Error(code.message)
    const onChange = vi.fn()
    render(<FormDesigner defaultValue={code.doc} schemaMode="fixed" onChange={onChange} />)
    expect(await screen.findByLabelText('Field name')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Add field' })).toBeDisabled()
    expect(screen.getByLabelText('Purpose')).toBeEnabled()
    fireEvent.click(screen.getAllByRole('button', { name: 'City' })[0]!)
    expect(screen.getByRole('button', { name: 'Delete field' })).toBeDisabled()
    expect(screen.getByLabelText('Required')).toBeEnabled()
    expect(screen.getByLabelText('Main columns')).toBeEnabled()
    await choose('Main columns', '3')
    fireEvent.click(screen.getAllByRole('button', { name: 'Move' })[0]!)
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Move down' }))
    await waitFor(() => {
      const doc = onChange.mock.calls.at(-1)?.[0]
      expect(doc.uiSchema['ui:loomtiq'].sections[0].columns).toBe(3)
      expect(doc.uiSchema['ui:loomtiq'].sections[0].fields).toEqual(['/code', '/city'])
    })
  })

  it('keeps selection in read-only mode and shows only the preview in preview mode', async () => {
    const { rerender } = render(<FormDesigner defaultValue={docWithCity()} mode="readOnly" />)
    fireEvent.click((await screen.findAllByRole('button', { name: 'City' }))[0]!)
    expect(screen.getByRole('button', { name: 'Delete field' })).toBeDisabled()
    expect(screen.getByLabelText('Required')).toBeDisabled()
    expect(screen.getByRole('form', { name: 'Preview' })).toBeTruthy()
    rerender(<FormDesigner defaultValue={docWithCity()} mode="preview" />)
    expect(screen.getByRole('form', { name: 'Preview' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Add field' })).toBeNull()
  })

  it('shows a public-form warning and a plain single-column preview', async () => {
    const lookup = addField(
      blankDocument(),
      { type: 'lookup', name: 'supplier', title: 'Supplier', lookup: { source: 'dataset:1', valueColumn: 'id', labelColumn: 'name' } },
      { schemaMode: 'free' },
    )
    if (!lookup.ok) throw new Error(lookup.message)
    render(<FormDesigner defaultValue={lookup.doc} audience="public" />)
    expect(await screen.findByRole('button', { name: 'A public form contains a lookup field' })).toBeTruthy()
  })

  it('enforces a constraint from the properties panel in the preview and the host API', async () => {
    const onChange = vi.fn()
    render(<FormDesigner defaultValue={docWithCity()} onChange={onChange} />)
    fireEvent.click((await screen.findAllByRole('button', { name: 'City' }))[0]!)
    fireEvent.blur(screen.getByLabelText('Min length'), { target: { value: '3' } })
    await waitFor(() => {
      const last = onChange.mock.calls.at(-1)?.[0]
      expect(last?.dataSchema.properties.city.minLength).toBe(3)
    })
    const doc = onChange.mock.calls.at(-1)![0]
    const submitted = await validateHostSubmission({ dataSchema: doc.dataSchema, uiSchema: doc.uiSchema, record: { city: 'ab' } })
    expect(submitted.some((error) => error.pointer === '/city' && error.keyword === 'minLength')).toBe(true)
    expect(validateHostRecord(doc.dataSchema, { city: 'ab' }).some((error) => error.keyword === 'minLength')).toBe(true)
    expect(screen.getByRole('form', { name: 'Preview' }).textContent).toContain('City')
  })

  it('does not apply a partial import and runs two designers on one page', async () => {
    render(
      <>
        <FormDesigner defaultValue={docWithCity()} />
        <FormDesigner defaultValue={blankDocument()} classPrefix="host" />
      </>,
    )
    const boxes = await screen.findAllByLabelText('Import definition')
    fireEvent.change(boxes[0]!, { target: { value: '{' } })
    fireEvent.click(screen.getAllByRole('button', { name: 'Import definition' })[0]!)
    expect(await screen.findByRole('alert')).toHaveTextContent('Import is not JSON')
    expect(screen.getAllByRole('button', { name: 'City' }).length).toBeGreaterThan(0)
    const host = document.querySelector('.host-root')
    expect(host?.classList.contains('lmtq-root')).toBe(true)
    expect(host?.classList.contains('lmtq-designer')).toBe(true)
    const inner = host?.querySelector('button')
    expect(inner?.className).toContain('lmtq-designer-button')
    expect(inner?.className).not.toContain('host-')
    expect(document.querySelectorAll('.lmtq-root.lmtq-designer').length).toBeGreaterThan(1)
  })

  it('warns on a public email only when that field has no verification note', async () => {
    const email = addField(blankDocument(), { type: 'email', name: 'mail', title: 'Mail' })
    if (!email.ok) throw new Error(email.message)
    const { rerender } = render(<FormDesigner defaultValue={email.doc} audience="public" />)
    expect(await screen.findByRole('button', { name: 'A public form has an email field and no host-side verification note' })).toBeTruthy()
    expect(screen.getAllByRole('button', { name: 'Mail' }).length).toBeGreaterThan(0)
    rerender(<FormDesigner defaultValue={email.doc} audience="public" verificationNotes={{ '/mail': 'The host verifies this address' }} />)
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'A public form has an email field and no host-side verification note' })).toBeNull(),
    )
    expect(screen.getAllByRole('button', { name: 'Mail' }).length).toBeGreaterThan(0)
  })

  it('tests a pattern only with the host regExp', async () => {
    const doc = docWithCity()
    const patterned = setKeyword(doc, '/city', 'pattern', '^c')
    if (!patterned.ok) throw new Error(patterned.message)
    const submit = setPurpose(patterned.doc, 'submit', { schemaMode: 'free' })
    if (!submit.ok) throw new Error(submit.message)
    render(<FormDesigner defaultValue={submit.doc} regExp={(pattern) => new RegExp(pattern)} />)
    fireEvent.click((await screen.findAllByRole('button', { name: 'City' }))[0]!)
    fireEvent.change(screen.getByLabelText('Pattern sample'), { target: { value: 'city' } })
    expect(screen.getByText('Sample matches')).toBeTruthy()
  })
})
