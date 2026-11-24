// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SchemaForm, browserErrors } from '../src/index.js'
import { gateRecord } from '../src/assess.js'
import { clearFormatCache } from '../src/format.js'
import { layoutKey } from '../src/layout-key.js'
import { clearFormModelCache, getFormModel } from '../src/model.js'

afterEach(() => {
  cleanup()
  clearFormModelCache()
  clearFormatCache()
})

const schema = {
  type: 'object',
  additionalProperties: false,
  required: ['title'],
  properties: {
    id: { type: 'string', title: 'Id', readOnly: true },
    title: { type: 'string', title: 'Title', minLength: 1 },
    site: { type: 'string', title: 'Site', readOnly: true },
  },
}

const ui = {
  'ui:order': ['id', 'title', 'site'],
  site: { 'ui:loomtiq': { display: 'link' } },
}

describe('read-only tampering', () => {
  it('rejects a tampered read-only value and does not submit it', async () => {
    const onSubmit = vi.fn()
    render(
      <SchemaForm
        dataSchema={schema}
        uiSchema={ui}
        mode="edit"
        before={{ id: 'a', title: 'Hello', site: 'https://example.com/a' }}
        value={{ id: 'b', title: 'Hello', site: 'https://example.com/a' }}
        onSubmit={onSubmit}
      />,
    )
    expect(screen.getByText('Id').closest('[data-pointer="/id"]')?.querySelector('input, textarea, select')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }))
    await vi.waitFor(() => {
      expect(document.querySelector('[data-pointer="/id"]')?.textContent).toContain("This field can't be changed")
    })
    expect(onSubmit).not.toHaveBeenCalled()
  })
})

describe('unsafe keys', () => {
  it('rejects __proto__, constructor, and prototype keys without polluting objects', async () => {
    for (const key of ['__proto__', 'constructor', 'prototype'] as const) {
      const value = Object.create(null) as Record<string, unknown>
      value.title = 'Hello'
      Object.defineProperty(value, key, { value: { admin: true }, enumerable: true, configurable: true })
      const view = render(<SchemaForm dataSchema={schema} uiSchema={ui} mode="edit" value={value} onSubmit={vi.fn()} />)
      expect(screen.getByText(`This field name is not allowed (${key})`)).toBeTruthy()
      expect(({} as { admin?: boolean }).admin).toBeUndefined()
      view.unmount()
    }
  })

  it('blocks submit for a top-level unsafe key the same way as a nested one', async () => {
    const nestedSchema = {
      type: 'object',
      properties: { title: { type: 'string', title: 'Title' }, bag: { type: 'object', properties: { ok: { type: 'string', title: 'Ok' } } } },
    }
    for (const key of ['__proto__', 'constructor', 'prototype'] as const) {
      for (const source of ['value', 'defaultValue', 'draft', 'initialValues'] as const) {
        const top = Object.create(null) as Record<string, unknown>
        top.title = 'Hello'
        Object.defineProperty(top, key, { value: { admin: true }, enumerable: true, configurable: true })
        const nested = { title: 'Hello', bag: Object.create(null) as Record<string, unknown> }
        Object.defineProperty(nested.bag, key, { value: 1, enumerable: true, configurable: true })
        for (const [kind, record] of [['top', top], ['nested', nested]] as const) {
          const onSubmit = vi.fn()
          const mode = source === 'initialValues' ? 'submit' : 'edit'
          const view = render(
            <SchemaForm dataSchema={nestedSchema} uiSchema={{}} mode={mode} onSubmit={onSubmit} {...{ [source]: record }} />,
          )
          if (kind === 'top') expect(view.getByText(`This field name is not allowed (${key})`).textContent).toContain(key)
          if (source === 'draft') expect(view.queryByText(`Could not place ${key}`)).toBeNull()
          fireEvent.click(screen.getByRole('button', { name: 'Submit' }))
          await vi.waitFor(() => expect(document.querySelector('.lmtq-form-summary')?.textContent).toContain(key))
          expect(onSubmit).not.toHaveBeenCalled()
          view.unmount()
        }
      }
    }
  })
})

describe('record size', () => {
  it('size is checked before the deep walk', () => {
    let walked = false
    const errors = gateRecord({ title: 'x'.repeat(80) }, 20, () => {
      walked = true
      return [{ pointer: '/id', keyword: 'readOnly', message: "This field can't be changed", params: {} }]
    })
    expect(errors.errors.map((error) => error.keyword)).toEqual(['limit'])
    expect(errors.errors[0]?.message).toBe('Record is too large')
    expect(walked).toBe(false)
  })

  it('an oversized record does not surface a later read-only error', () => {
    render(
      <SchemaForm
        dataSchema={schema}
        uiSchema={ui}
        mode="edit"
        maxRecordBytes={40}
        before={{ id: 'a', title: 'Hello' }}
        value={{ id: 'tampered', title: 'x'.repeat(80) }}
      />,
    )
    expect(screen.getByRole('alert').textContent).toContain('Record is too large')
    expect(screen.queryByText("This field can't be changed")).toBeNull()
  })
})

describe('host regular expressions', () => {
  it('submit validation uses the host regExp engine', async () => {
    const regExp = vi.fn((pattern: string, flags: string) => new RegExp('$a', flags || undefined))
    const errors = await browserErrors({
      dataSchema: { type: 'string', pattern: '^[0-9]+$' },
      uiSchema: {},
      record: '12',
      mode: 'submit',
      regExp,
    })
    expect(regExp).toHaveBeenCalled()
    expect(errors.length).toBeGreaterThan(0)
  })

  it('edit validation uses the host regExp engine', async () => {
    const regExp = vi.fn((pattern: string, flags: string) => new RegExp('$a', flags || undefined))
    const errors = await browserErrors({
      dataSchema: { type: 'object', properties: { title: { type: 'string', pattern: '^[0-9]+$' } } },
      uiSchema: {},
      record: { title: '12' },
      mode: 'edit',
      before: { title: '12' },
      regExp,
    })
    expect(regExp).toHaveBeenCalled()
    expect(errors.some((error) => error.keyword === 'pattern')).toBe(true)
  })
})

describe('link schemes', () => {
  const hostile = [
    'javascript:alert(1)',
    'JaVaScRiPt:alert(1)',
    'data:text/html,hi',
    'DATA:text/html,hi',
    'vbscript:msgbox(1)',
    'file:///etc/passwd',
    'blob:https://example.com/uuid',
    ' javascript:alert(1)',
    'java\nscript:alert(1)',
    'java\tscript:alert(1)',
    '\u0000https://example.com',
    'https://user:pass@evil.com/',
    'https://trusted.example@evil.com/',
    'https://example.com/path\n',
  ]

  it('renders only absolute http and https links without credentials', () => {
    const { rerender } = render(<SchemaForm dataSchema={schema} uiSchema={ui} value={{ id: 'a', title: 'Hello', site: 'https://example.com/a' }} />)
    const link = screen.getByRole('link', { name: 'https://example.com/a' })
    expect(link.getAttribute('href')).toBe('https://example.com/a')
    expect(link.getAttribute('rel')).toBe('noopener noreferrer')
    expect(link.getAttribute('target')).toBe('_blank')
    for (const site of hostile) {
      rerender(<SchemaForm dataSchema={schema} uiSchema={ui} value={{ id: 'a', title: 'Hello', site }} />)
      expect(screen.queryByRole('link'), site).toBeNull()
      expect(document.body.textContent?.includes(site), site).toBe(true)
    }
    rerender(<SchemaForm dataSchema={schema} uiSchema={ui} value={{ id: 'a', title: 'Hello', site: 'HTTP://EXAMPLE.COM/ok' }} />)
    expect(screen.getByRole('link').getAttribute('href')).toBe('http://example.com/ok')
  })
})

describe('server markup', () => {
  it('renders no style attributes', () => {
    const html = renderToString(
      <SchemaForm dataSchema={schema} uiSchema={ui} theme="dark" value={{ id: 'a', title: 'Hello', site: 'https://example.com/a' }} />,
    )
    expect(html.includes('style=')).toBe(false)
    expect(html).toContain('class="lmtq-root lmtq-form"')
    expect(html).toContain('data-theme="dark"')
    expect(html).toContain('https://example.com/a')
    expect(html).toContain('>a<')
  })
})

describe('layout cache', () => {
  const base = { dataSchema: schema, uiSchema: ui, mode: 'edit', widgetNames: '', displayNames: '' }

  it('layout key includes the data schema', () => {
    expect(layoutKey(base)).not.toBe(layoutKey({ ...base, dataSchema: { ...schema, title: 'Other' } }))
  })

  it('layout key includes the ui schema', () => {
    expect(layoutKey(base)).not.toBe(layoutKey({ ...base, uiSchema: { ...ui, 'ui:title': 'Renamed' } }))
  })

  it('layout key includes the mode', () => {
    expect(layoutKey(base)).not.toBe(layoutKey({ ...base, mode: 'submit' }))
  })

  it('layout key includes widget names', () => {
    expect(layoutKey(base)).not.toBe(layoutKey({ ...base, widgetNames: 'supplierPicker' }))
  })

  it('layout key includes display names', () => {
    expect(layoutKey(base)).not.toBe(layoutKey({ ...base, displayNames: 'spark' }))
  })

  it('a registered widget is not reported as missing', () => {
    const input = {
      dataSchema: schema,
      uiSchema: { ...ui, title: { 'ui:widget': 'supplierPicker' } },
      mode: 'edit' as const,
      displays: [],
    }
    const missing = getFormModel({ ...input, widgets: [] })
    const present = getFormModel({ ...input, widgets: ['supplierPicker'] })
    expect(missing.ok && missing.fields.find((field) => field.name === 'title')?.widgetIssue).toBeTruthy()
    expect(present.ok && present.fields.find((field) => field.name === 'title')?.hostWidget).toBe(true)
  })
})
