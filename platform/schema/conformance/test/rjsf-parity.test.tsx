import { readFileSync, writeFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import Form from '@rjsf/core'
import validator from '@rjsf/validator-ajv8'
import { canonicalJson, compileDataSchema, contentHash, placedPropertyNames, validateDefinition, validateRecord } from '@loomtiq/schema-core'
import { describe, expect, it } from 'vitest'
import invoiceRecord from '../../core/fixtures/invoice.record.json'
import invoiceSchema from '../../core/fixtures/invoice.data-schema.json'
import invoiceUi from '../../core/fixtures/invoice.ui-schema.json'
import lookupRecord from '../../core/fixtures/lookup.record.json'
import lookupSchema from '../../core/fixtures/lookup.data-schema.json'
import lookupUi from '../../core/fixtures/lookup.ui-schema.json'
import settingsRecord from '../../core/fixtures/settings.record.json'
import settingsSchema from '../../core/fixtures/settings.data-schema.json'
import settingsUi from '../../core/fixtures/settings.ui-schema.json'
import poSchema from '../../core/fixtures/po.data-schema.json'
import poUi from '../../core/fixtures/po.ui-schema.json'
import samples from '../corpus/samples.json'
import { constraintMutations } from '../src/mutate.js'
import { gapsMarkdown } from '../src/gaps.js'
import { lmtqMarkup, rjsfMarkup } from '../src/render.js'
import { stripExtensions } from '../src/strip.js'

const REQUIRED = [
  'Simple',
  'Nested',
  'Arrays',
  'Numbers',
  'Ordering',
  'References',
  'Date & time',
  'Validation',
  'If Then Else',
  'Property dependencies',
  'Nullable',
  'Defaults',
  'Large',
  'Examples',
  'Errors',
  'One Of',
  'Any Of',
  'Schema dependencies',
  'Pattern Properties',
  'Additional Properties',
  'Files',
  'Bundled Schema',
]

const TIER_PATH = new URL('../corpus/expected-tiers.json', import.meta.url)
const README_PATH = new URL('../README.md', import.meta.url)

type Sample = { id: string; title: string; schema: unknown; uiSchema: unknown; formData: unknown }

const corpus = withTrimmed(samples as Sample[])

function tierOf(sample: Sample): string {
  return validateDefinition({ dataSchema: sample.schema, uiSchema: sample.uiSchema }).tier
}

function plain(html: string): string {
  return html.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&')
}

function validity(schema: unknown, data: unknown, tier: string): void {
  let lmtq: 'valid' | 'invalid' | 'error'
  try {
    const compiled = compileDataSchema(schema)
    lmtq = validateRecord(compiled, data).length === 0 ? 'valid' : 'invalid'
  } catch {
    lmtq = 'error'
  }
  let rjsf: 'valid' | 'invalid' | 'error'
  try {
    const result = validator.validateFormData(data as never, schema as never)
    rjsf = result.errors.length === 0 ? 'valid' : 'invalid'
  } catch {
    rjsf = 'error'
  }
  if (lmtq === 'error') {
    // Ajv strictTuples / strictTypes / draft-07 refuse some tier C schemas that rjsf compiles with strict: false.
    expect(tier, JSON.stringify(data)).toBe('C')
    return
  }
  expect(lmtq, JSON.stringify(data)).toBe(rjsf)
}

function labelOrder(html: string, names: string[]): string[] {
  return names
    .map((name) => ({ name, at: html.indexOf(name) }))
    .filter((item) => item.at >= 0)
    .sort((left, right) => left.at - right.at)
    .map((item) => item.name)
}

const PO_LABELS = ['PO number', 'Supplier', 'Status', 'Order date', 'Currency', 'Confidence', 'Method', 'Address', 'SKU', 'Description', 'Qty', 'Unit price']

describe('tiers and rendering', () => {
  it('keeps trimmed Arrays without tuples and References without only node', () => {
    const arrays = corpus.find((sample) => sample.title === 'Arrays (no tuples)')
    const references = corpus.find((sample) => sample.title === 'References (local ref)')
    expect(arrays).toBeTruthy()
    expect(references).toBeTruthy()
    const arrayProperties = (arrays!.schema as { properties: Record<string, unknown> }).properties
    expect(arrayProperties.fixedItemsList).toBeUndefined()
    expect(arrayProperties.fixedNoToolbar).toBeUndefined()
    const schema = references!.schema as { properties: Record<string, unknown>; definitions: Record<string, unknown> }
    expect(schema.properties.tree).toBeUndefined()
    expect(schema.properties.contact).toBeUndefined()
    expect(schema.definitions.node).toBeUndefined()
    expect(schema.definitions.personType).toBeTruthy()
    expect(schema.definitions.companyType).toBeTruthy()
    expect(tierOf(arrays!)).toBe('B')
    expect(tierOf(references!)).toBe('B')
  })

  it('assigns the expected tier and renders tier A and B without an exception', () => {
    const titles = new Set(corpus.map((sample) => sample.title))
    for (const title of REQUIRED) expect(titles, title).toContain(title)
    const actual: Record<string, string> = {}
    for (const sample of corpus) actual[sample.title] = tierOf(sample)
    if (process.env.WRITE_TIERS === '1') {
      writeFileSync(TIER_PATH, `${JSON.stringify(actual, null, 2)}\n`)
    }
    const expected = JSON.parse(readFileSync(TIER_PATH, 'utf8')) as Record<string, string>
    expect(actual).toEqual(expected)
    for (const sample of corpus) {
      let html = ''
      expect(() => {
        html = plain(lmtqMarkup(sample.schema, sample.uiSchema, sample.formData))
      }, sample.title).not.toThrow()
      if (actual[sample.title] === 'A' || actual[sample.title] === 'B') {
        expect(html, sample.title).not.toContain("This form can't be shown")
        assertFieldsRender(sample, html)
      } else {
        expect(html, sample.title).toContain("This form can't be shown")
        expect(html.match(/<(input|select|textarea)\b/g) ?? [], sample.title).toEqual([])
      }
    }
  })
})

describe('round trip', () => {
  it('is byte-identical in canonical JSON when nothing is edited', () => {
    for (const sample of corpus.slice(0, 1).concat(corpus)) {
      for (const document of [sample.schema, sample.uiSchema]) {
        const before = canonicalJson(document)
        validateDefinition({ dataSchema: sample.schema, uiSchema: sample.uiSchema })
        expect(canonicalJson(document)).toBe(before)
        expect(canonicalJson(JSON.parse(before))).toBe(before)
        expect(contentHash(JSON.parse(before))).toBe(contentHash(document))
      }
    }
  })
})

describe('validity', () => {
  it('agrees with rjsf on every sample record and generated mutation', () => {
    for (const sample of corpus) {
      const tier = tierOf(sample)
      validity(sample.schema, sample.formData ?? {}, tier)
      for (const mutated of constraintMutations(sample.schema, isRecord(sample.formData) ? sample.formData : {})) {
        validity(sample.schema, mutated, tier)
      }
    }
  })
})

describe('rjsf reference', () => {
  const record = {
    poNumber: 'PO-10482',
    supplier: 'Northwind',
    status: 'open',
    orderDate: '2026-10-28',
    currency: 'USD',
    extractConfidence: 0.82,
    deliveryMethod: 'courier',
    deliveryAddress: '12 Dock Street',
    lines: [
      { sku: 'GL-220', description: 'Clear', qty: 4, unitPrice: 112.5 },
      { sku: 'GL-221', description: 'Tinted', qty: 2, unitPrice: 19.99 },
    ],
    total: 489.98,
  }

  it('asserts rjsf label order, not only presence', () => {
    const warnings: string[] = []
    const error = console.error
    console.error = (...args: unknown[]) => {
      warnings.push(args.map(String).join(' '))
    }
    try {
      const rjsf = rjsfMarkup(poSchema, poUi, record)
      const lmtq = lmtqMarkup(poSchema, poUi, record)
      expect(labelOrder(lmtq, PO_LABELS)).toEqual(labelOrder(rjsf, PO_LABELS))
      expect(labelOrder(lmtq, PO_LABELS)).toEqual(PO_LABELS)
      expect(rjsf).toContain('US dollar')
      expect(lmtq).toContain('US dollar')
      expect(warnings.filter((line) => /Warning|Invalid/.test(line))).toEqual([])
    } finally {
      console.error = error
    }
  })

  it('renders every schema fixture in rjsf, and stripped markup is identical', () => {
    const fixtures = [
      { name: 'purchase order', schema: poSchema, ui: poUi, record, readOnly: true },
      { name: 'invoice', schema: invoiceSchema, ui: invoiceUi, record: invoiceRecord, readOnly: true },
      { name: 'settings', schema: settingsSchema, ui: settingsUi, record: settingsRecord, readOnly: true },
      { name: 'lookup', schema: lookupSchema, ui: lookupUi, record: lookupRecord, readOnly: false },
    ]
    for (const fixture of fixtures) {
      const warnings: string[] = []
      const error = console.error
      console.error = (...args: unknown[]) => {
        warnings.push(args.map(String).join(' '))
      }
      try {
        const full = rjsfMarkup(fixture.schema, fixture.ui, fixture.record)
        const stripped = rjsfMarkup(stripExtensions(fixture.schema), stripExtensions(fixture.ui), fixture.record)
        expect(full, fixture.name).toBe(stripped)
        expect(warnings.filter((line) => /Warning|Invalid/.test(line)), fixture.name).toEqual([])
        const lmtq = lmtqMarkup(fixture.schema, fixture.ui, fixture.record)
        const labels = fixtureLabels(fixture.schema, fixture.ui)
        expect(labels.length, fixture.name).toBeGreaterThan(0)
        expect(labelOrder(full, labels), fixture.name).toEqual(labels)
        expect(labelOrder(lmtq, labels), fixture.name).toEqual(labelOrder(full, labels))
        if (fixture.readOnly) {
          expect(full, fixture.name).toContain('readOnly')
          expect(lmtq, fixture.name).toContain('read-only')
        }
        if (fixture.name === 'invoice') expect(full, fixture.name).toContain('US dollar')
      } finally {
        console.error = error
      }
    }
  })
})

describe('plain rjsf lookup', () => {
  it('renders a text input holding the key', () => {
    const html = rjsfMarkup(lookupSchema, lookupUi, lookupRecord)
    expect(html).toContain('type="text"')
    expect(html).toContain('value="sup-1"')
    expect(html).not.toContain('dataset-lookup')
  })
})

describe('lookup label column', () => {
  it('never reads labelColumn', () => {
    const html = lmtqMarkup(
      {
        type: 'object',
        properties: {
          supplierId: { type: 'string', title: 'Supplier', 'x-loomtiq': { lookup: { source: 'suppliers', valueColumn: 'id' } } },
        },
      },
      { supplierId: { 'ui:loomtiq': { widget: 'dataset-lookup', source: 'suppliers', valueColumn: 'id', labelColumn: 'UNUSED_LABEL_COLUMN' } } },
      { supplierId: 'sup-1' },
    )
    expect(html).not.toContain('UNUSED_LABEL_COLUMN')
    expect(html).toContain('Lookup not configured')
  })
})

describe('unknown widget', () => {
  const schema = { type: 'object', properties: { name: { type: 'string', title: 'Name' } } }
  const ui = { name: { 'ui:widget': 'supplierPicker' } }

  it('renders the fallback with a warning and does not throw', () => {
    const html = plain(lmtqMarkup(schema, ui, { name: 'Alpha' }))
    expect(html).toContain('Widget "supplierPicker" is not available')
    expect(html).toContain('type="text"')
    expect(html).toContain('Alpha')
  })

  it('documents that rjsf throws on the same unknown widget', () => {
    expect(() =>
      renderToStaticMarkup(createElement(Form, { schema: schema as never, uiSchema: ui as never, formData: { name: 'Alpha' }, validator })),
    ).toThrow(/supplierPicker/)
  })
})

describe('tier B rendering', () => {
  it('renders a local $ref as the referenced fields', () => {
    const schema = {
      type: 'object',
      definitions: { address: { type: 'object', properties: { street: { type: 'string', title: 'Street' } } } },
      properties: { billing: { $ref: '#/definitions/address', title: 'Billing' } },
    }
    const html = lmtqMarkup(schema, {}, { billing: { street: 'Dock' } })
    expect(html).toContain('Street')
    expect(html).toContain('Dock')
    expect(validateDefinition({ dataSchema: schema, uiSchema: {} }).tier).toBe('B')
  })

  it('renders a nullable union', () => {
    const schema = { type: 'object', properties: { age: { type: ['integer', 'null'], title: 'Age' } } }
    const html = lmtqMarkup(schema, {}, { age: null })
    expect(html).toContain('Age')
    expect(html).not.toContain("This form can't be shown")
  })

  it('shows then-added properties only while the condition holds', () => {
    const sample = corpus.find((item) => item.title === 'If Then Else')
    expect(sample).toBeTruthy()
    const empty = lmtqMarkup(sample!.schema, sample!.uiSchema, {})
    expect(empty).toContain('These conditions disagree on the allowed values')
    const cat = lmtqMarkup(sample!.schema, sample!.uiSchema, { animal: 'Cat' })
    expect(cat).toContain('meat')
    expect(cat).not.toContain('>lake<')
    const fish = lmtqMarkup(sample!.schema, sample!.uiSchema, { animal: 'Fish' })
    expect(fish).toContain('worms')
    expect(fish).toContain('lake')
    expect(fish).not.toContain('>meat<')
  })

  it('renders alt-date, alt-datetime, and color', () => {
    const sample = corpus.find((item) => item.title === 'Date & time')
    expect(sample).toBeTruthy()
    const html = lmtqMarkup(sample!.schema, sample!.uiSchema, sample!.formData)
    expect(html).toContain('ant-picker')
    expect(html).not.toContain('Shown as a date input')
    expect(html).toContain('data-lmtq-alt="date"')
    const defined = validateDefinition({ dataSchema: sample!.schema, uiSchema: sample!.uiSchema })
    expect(defined.warnings.some((warning) => warning.message === 'Widget "alt-date" is shown as a date input')).toBe(true)
    expect(defined.warnings.some((warning) => warning.message === 'Widget "alt-datetime" is shown as a date input')).toBe(true)
    const color = lmtqMarkup(
      { type: 'object', properties: { ink: { type: 'string', title: 'Ink' } } },
      { ink: { 'ui:widget': 'color' } },
      {},
    )
    expect(color).toContain('type="color"')
    expect(color).toContain('No color selected')
  })
})

describe('gaps', () => {
  it('matches the generated profile README', () => {
    if (process.env.UPDATE_GAPS === '1') writeFileSync(README_PATH, gapsMarkdown())
    expect(readFileSync(README_PATH, 'utf8')).toBe(gapsMarkdown())
  })
})

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function withTrimmed(list: Sample[]): Sample[] {
  const arrays = list.find((sample) => sample.title === 'Arrays')
  const references = list.find((sample) => sample.title === 'References')
  const extra: Sample[] = []
  if (arrays && isRecord(arrays.schema) && isRecord(arrays.schema.properties)) {
    const schema = structuredClone(arrays.schema)
    const properties = schema.properties as Record<string, unknown>
    delete properties.fixedItemsList
    delete properties.fixedNoToolbar
    const ui = isRecord(arrays.uiSchema) ? structuredClone(arrays.uiSchema) : {}
    delete ui.fixedItemsList
    delete ui.fixedNoToolbar
    const formData = isRecord(arrays.formData) ? structuredClone(arrays.formData) : {}
    delete formData.fixedItemsList
    delete formData.fixedNoToolbar
    extra.push({ id: 'arrays-trimmed', title: 'Arrays (no tuples)', schema, uiSchema: ui, formData })
  }
  if (references && isRecord(references.schema) && isRecord(references.schema.properties)) {
    const schema = structuredClone(references.schema)
    const properties = schema.properties as Record<string, unknown>
    delete properties.tree
    delete properties.contact
    if (isRecord(schema.definitions)) delete schema.definitions.node
    const ui = isRecord(references.uiSchema) ? structuredClone(references.uiSchema) : {}
    if (Array.isArray(ui['ui:order'])) ui['ui:order'] = (ui['ui:order'] as unknown[]).filter((name) => name === 'billing_address' || name === 'shipping_address')
    if (isRecord(ui['ui:definitions'])) {
      const definitions = ui['ui:definitions'] as Record<string, unknown>
      delete definitions['#/definitions/node']
    }
    const formData = isRecord(references.formData) ? structuredClone(references.formData) : {}
    delete formData.tree
    delete formData.contact
    extra.push({ id: 'references-trimmed', title: 'References (local ref)', schema, uiSchema: ui, formData })
  }
  return [...list, ...extra]
}

function assertFieldsRender(sample: Sample, html: string): void {
  if (sample.title === 'Single' || sample.title === 'Fallback (unknown schema)') {
    expect(html, sample.title).toContain('Record must be a JSON object')
    return
  }
  if (sample.title === 'Custom') expect(html).toContain('Field "geo" is not available')
  const names = placedPropertyNames(sample.schema)
  expect(names.length, sample.title).toBeGreaterThan(0)
  const controls = html.match(/<(input|select|textarea)\b/g) ?? []
  expect(controls.length, sample.title).toBeGreaterThan(0)
  for (const name of names) {
    if (hiddenWidget(sample.uiSchema, name)) continue
    const title = propertyTitle(sample.schema, name) ?? name
    expect(html.includes(title) || html.includes(name), `${sample.title} ${name}`).toBe(true)
  }
}

function hiddenWidget(uiSchema: unknown, name: string): boolean {
  if (!isRecord(uiSchema)) return false
  const node = uiSchema[name]
  return isRecord(node) && (node['ui:widget'] === 'hidden' || node['ui:field'] === 'hidden')
}

function propertyTitle(schema: unknown, name: string): string | undefined {
  let title: string | undefined
  const visit = (node: unknown): void => {
    if (!isRecord(node) || title) return
    if (isRecord(node.properties)) {
      const child = node.properties[name]
      if (isRecord(child) && typeof child.title === 'string') title = child.title
    }
    if (Array.isArray(node.allOf)) for (const branch of node.allOf) visit(branch)
    if (isRecord(node.then)) visit(node.then)
    if (isRecord(node.else)) visit(node.else)
  }
  visit(schema)
  return title
}

function fixtureLabels(schema: unknown, uiSchema: unknown): string[] {
  const names = placedPropertyNames(schema).filter((name) => !hiddenWidget(uiSchema, name))
  return orderNames(names, uiSchema).map((name) => uiTitle(uiSchema, name) ?? propertyTitle(schema, name) ?? name)
}

function orderNames(names: string[], uiSchema: unknown): string[] {
  if (!isRecord(uiSchema) || !Array.isArray(uiSchema['ui:order'])) return names
  const order = uiSchema['ui:order'].filter((name): name is string => typeof name === 'string' && name !== '*')
  const star = uiSchema['ui:order'].includes('*')
  const before = order.filter((name) => names.includes(name))
  if (!star) return before
  const rest = names.filter((name) => !before.includes(name))
  return [...before, ...rest]
}

function uiTitle(uiSchema: unknown, name: string): string | undefined {
  if (!isRecord(uiSchema)) return undefined
  const node = uiSchema[name]
  if (!isRecord(node)) return undefined
  return typeof node['ui:title'] === 'string' ? node['ui:title'] : undefined
}
