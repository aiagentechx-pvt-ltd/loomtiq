// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import axe from 'axe-core'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { SchemaForm } from '../src/index.js'
import { clearFormModelCache } from '../src/model.js'

const here = dirname(fileURLToPath(import.meta.url))
const LEGEND = 'Required fields are marked with *'

afterEach(() => {
  cleanup()
  document.head.querySelectorAll('style').forEach((node) => node.remove())
  clearFormModelCache()
})

const supplierSchema = {
  type: 'object',
  required: ['supplier'],
  properties: { supplier: { type: 'string', title: 'Supplier' }, note: { type: 'string', title: 'Note' } },
}

const controlsSchema = {
  type: 'object',
  required: ['text', 'area', 'pick', 'day', 'count', 'choice', 'agree', 'power'],
  properties: {
    text: { type: 'string', title: 'Text' },
    area: { type: 'string', title: 'Area' },
    pick: { type: 'string', title: 'Pick', enum: ['a', 'b'] },
    day: { type: 'string', title: 'Day', format: 'date' },
    count: { type: 'number', title: 'Count' },
    choice: { type: 'string', title: 'Choice', enum: ['x', 'y'] },
    agree: { type: 'boolean', title: 'Agree' },
    power: { type: 'boolean', title: 'Power' },
    plain: { type: 'string', title: 'Plain' },
  },
}
const controlsUi = { pick: { 'ui:widget': 'select' }, area: { 'ui:widget': 'textarea' }, choice: { 'ui:widget': 'radio' }, agree: { 'ui:widget': 'checkbox' }, power: { 'ui:loomtiq': { widget: 'switch' } } }

const conditionalSchema = {
  type: 'object',
  properties: { animal: { type: 'string', title: 'Animal' } },
  allOf: [
    {
      if: { properties: { animal: { const: 'Cat' } } },
      then: { properties: { food: { type: 'string', title: 'Food' } }, required: ['food'] },
    },
  ],
}

describe('required marker', () => {
  it('#128 TC1 hides the star from assistive technology and keeps it out of the name', () => {
    const view = render(<SchemaForm dataSchema={supplierSchema} uiSchema={{}} />)
    const star = view.container.querySelector('label span')
    expect(star?.textContent).toBe(' *')
    expect(star?.getAttribute('aria-hidden')).toBe('true')
    expect(screen.getByRole('textbox', { name: 'Supplier' })).toBeTruthy()
  })

  it('#128 TC2 prints one legend only when a visible field is required', () => {
    const view = render(<SchemaForm dataSchema={supplierSchema} uiSchema={{}} />)
    expect(screen.getAllByText(LEGEND)).toHaveLength(1)
    view.unmount()
    render(<SchemaForm dataSchema={{ type: 'object', properties: { note: { type: 'string', title: 'Note' } } }} uiSchema={{}} />)
    expect(screen.queryByText(LEGEND)).toBeNull()
  })

  it('#128 TC3 follows a condition that makes the field required', () => {
    const view = render(<SchemaForm dataSchema={conditionalSchema} uiSchema={{}} defaultValue={{ animal: 'Fish' }} />)
    fireEvent.change(screen.getByLabelText('Animal'), { target: { value: 'Fish' } })
    expect(screen.queryByText(LEGEND)).toBeNull()
    fireEvent.change(screen.getByLabelText('Animal'), { target: { value: 'Cat' } })
    expect(view.container.querySelector('[data-pointer="/food"] span[aria-hidden="true"]')).toBeTruthy()
    expect(screen.getAllByText(LEGEND)).toHaveLength(1)
    fireEvent.change(screen.getByLabelText('Animal'), { target: { value: 'Fish' } })
    expect(view.container.querySelector('[data-pointer="/food"]')).toBeNull()
    expect(screen.queryByText(LEGEND)).toBeNull()
  })

  it('#128 TC4 sets aria-required on the controls whose role allows it', () => {
    const view = render(<SchemaForm dataSchema={controlsSchema} uiSchema={controlsUi} />)
    const flag = (pointer: string, selector: string) => {
      const control = view.container.querySelector(`[data-pointer="/${pointer}"] ${selector}`)
      expect(control, `${pointer} control`).toBeTruthy()
      return control?.getAttribute('aria-required')
    }
    expect(flag('text', 'input')).toBe('true')
    expect(flag('area', 'textarea')).toBe('true')
    expect(flag('pick', '[role="combobox"]')).toBe('true')
    expect(flag('day', 'input')).toBe('true')
    expect(flag('count', 'input')).toBe('true')
    expect(flag('choice', '[role="radiogroup"]')).toBe('true')
    expect(flag('agree', 'input')).toBe('true')
    expect(flag('plain', 'input')).toBeNull()
    expect(flag('power', '[role="switch"]')).toBeNull()
  })

  it('#128 TC5 gives a required read-only field no marker', () => {
    const schema = {
      type: 'object',
      required: ['code'],
      properties: { code: { type: 'string', title: 'Code', readOnly: true, default: 'C1' } },
    }
    const view = render(<SchemaForm dataSchema={schema} uiSchema={{}} value={{ code: 'C1' }} />)
    expect(view.container.querySelector('[data-pointer="/code"] label span[aria-hidden], [data-pointer="/code"] .lmtq-form-label span[aria-hidden]')).toBeNull()
    expect(screen.queryByText(LEGEND)).toBeNull()
  })

  it('#128 TC6 passes axe in light and dark', async () => {
    const style = document.createElement('style')
    style.textContent = readFileSync(join(here, '../src/form.css'), 'utf8')
    document.head.append(style)
    for (const theme of ['light', 'dark'] as const) {
      const view = render(<SchemaForm dataSchema={controlsSchema} uiSchema={controlsUi} theme={theme} />)
      const result = await axe.run(view.container, { resultTypes: ['violations'], rules: { 'color-contrast': { enabled: false } } })
      expect(result.violations.map((item) => item.id), theme).toEqual([])
      view.unmount()
    }
  })
})
