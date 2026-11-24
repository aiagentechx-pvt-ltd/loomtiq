import { compileDataSchema, decimalPattern, validateDefinition, validateRecord } from '@loomtiq/schema-core'
import { describe, expect, it } from 'vitest'
import { assessDocument } from '../src/assess.js'
import { HISTORY_LIMIT, commitHistory, redoHistory, undoHistory } from '../src/history.js'
import { emittedDocument, exportDefinitionJson, exportPair, importDefinition, importPair, normalizeDocument, sameDocument } from '../src/io.js'
import {
  addField,
  addSection,
  blankDocument,
  moveField,
  moveSection,
  placeSection,
  removeField,
  setDisplay,
  setEnum,
  setSchemaWidget,
  setKeyword,
  setMessage,
  setOption,
  setPurpose,
  setReadOnly,
  setRequired,
  setRequiredWhenVisible,
  setSectionColumns,
  setSpan,
  setSteps,
  setUiText,
  setVisibleWhen,
} from '../src/mutate.js'
import { displayChoices, schemaWidgetChoices } from '../src/view.js'
import { plainUiSchema } from '../src/plain-ui.js'
import { sampleRecord } from '../src/sample.js'

const free = { schemaMode: 'free' as const }
const fixed = { schemaMode: 'fixed' as const }

function added(name = 'city', type: 'text' | 'number' | 'select' | 'money' | 'lines' = 'text') {
  const result = addField(
    blankDocument(),
    {
      type,
      name,
      title: 'City',
      enumValues: type === 'select' ? ['a', 'b'] : undefined,
      currency: type === 'money' ? 'USD' : undefined,
      lineColumn: type === 'lines' ? 'sku' : undefined,
    },
    free,
  )
  if (!result.ok) throw new Error(result.message)
  return result.doc
}

describe('designer documents', () => {
  it('writes a field the definition accepts and keeps both documents', () => {
    const doc = added()
    expect(doc.dataSchema.properties).toMatchObject({ city: { type: 'string', title: 'City' } })
    expect(doc.uiSchema['ui:order']).toEqual(['city'])
    const defined = validateDefinition(doc, { designer: true })
    expect(defined.errors).toEqual([])
    const removed = removeField(doc, '/city', free)
    expect(removed.ok).toBe(true)
    if (removed.ok) expect(removed.doc.uiSchema['ui:order']).toEqual([])
  })

  it('blocks new fields and removal when the field list is fixed, and still edits constraints', () => {
    const doc = added('qty', 'number')
    expect(addField(doc, { type: 'text', name: 'extra' }, fixed).ok).toBe(false)
    expect(removeField(doc, '/qty', fixed).ok).toBe(false)
    const titled = setUiText(doc, '/qty', 'ui:title', 'Quantity', fixed)
    expect(titled.ok).toBe(true)
    expect(setSectionColumns(doc, 's_main', 3, fixed).ok).toBe(true)
    const moved = moveField(doc, '/qty', 's_main', 0, fixed)
    expect(moved.ok).toBe(true)
    if (moved.ok) {
      const root = moved.doc.uiSchema['ui:loomtiq'] as { sections: { fields: string[] }[] }
      expect(root.sections[0]?.fields).toEqual(['/qty'])
    }
    const later = addSection(doc, 'Later', fixed)
    expect(later.ok).toBe(true)
    if (later.ok) {
      const placed = placeSection(later.doc, 's_2', 0, fixed)
      expect(placed.ok).toBe(true)
      if (placed.ok) {
        const sections = (placed.doc.uiSchema['ui:loomtiq'] as { sections: { id: string }[] }).sections
        expect(sections.map((item) => item.id)).toEqual(['s_2', 's_main'])
      }
    }
    const minimum = setKeyword(doc, '/qty', 'minimum', 2, fixed)
    expect(minimum.ok).toBe(true)
    if (!minimum.ok) return
    const readOnly = setReadOnly(minimum.doc, '/qty', true)
    expect(readOnly.ok).toBe(true)
    if (!readOnly.ok) return
    const record = validateRecord(compileDataSchema(readOnly.doc.dataSchema), { qty: 1 })
    expect(record.some((error) => error.pointer === '/qty' && error.keyword === 'minimum')).toBe(true)
  })

  it('moves a field by index and keeps one hundred undo steps', () => {
    let doc = added('a')
    const second = addField(doc, { type: 'text', name: 'b', title: 'B' }, free)
    expect(second.ok).toBe(true)
    if (!second.ok) return
    doc = second.doc
    const section = addSection(doc, 'Other', free)
    expect(section.ok).toBe(true)
    if (!section.ok) return
    const moved = moveField(section.doc, '/b', 's_2', 0, free)
    expect(moved.ok).toBe(true)
    if (!moved.ok) return
    const root = moved.doc.uiSchema['ui:loomtiq'] as { sections: { id: string; fields: string[] }[] }
    expect(root.sections.find((item) => item.id === 's_2')?.fields).toEqual(['/b'])
    let history = { past: [] as typeof moved.doc[], present: blankDocument(), future: [] as typeof moved.doc[] }
    for (let index = 0; index < HISTORY_LIMIT + 5; index += 1) {
      const next = addField(history.present, { type: 'text', name: `f${index}` }, free)
      if (!next.ok) throw new Error(next.message)
      history = commitHistory(history, next.doc, sameDocument)
    }
    expect(history.past).toHaveLength(HISTORY_LIMIT)
    const undone = undoHistory(history)
    expect(undone.present).not.toBe(history.present)
    expect(redoHistory(undone).present).toEqual(history.present)
  })

  it('imports a whole definition or nothing, and exports canonical JSON', () => {
    const doc = added()
    const bad = importDefinition(doc, '{')
    expect(bad.applied).toBe(false)
    expect(bad.doc).toBe(doc)
    expect(bad.tier).toBe('C')
    expect(bad.errors).toEqual([{ level: 'error', code: 'IMPORT', pointer: '', message: 'Import is not JSON' }])
    expect(bad.warnings).toEqual([])
    const partial = importDefinition(doc, JSON.stringify({ dataSchema: { type: 'object' } }))
    expect(partial.applied).toBe(false)
    expect(partial.errors[0]?.message).toBe('Import needs a Data Schema and a UI Schema')
    const layouts = importDefinition(doc, JSON.stringify({ dataSchema: doc.dataSchema, uiSchema: doc.uiSchema, gridLayouts: [] }))
    expect(layouts.applied).toBe(false)
    expect(layouts.errors[0]?.message).toBe('gridLayouts must be an object')
    const tierC = importDefinition(doc, JSON.stringify({ dataSchema: { oneOf: [{ type: 'string' }] }, uiSchema: {} }))
    expect(tierC.applied).toBe(false)
    expect(tierC.tier).toBe('C')
    expect(tierC.doc).toBe(doc)
    const fresh = importPair(doc, JSON.stringify(doc.dataSchema), JSON.stringify(doc.uiSchema))
    expect(fresh.applied).toBe(true)
    expect(fresh.errors).toEqual([])
    expect(fresh.doc.dataSchema).toEqual(doc.dataSchema)
    const pairReject = importPair(doc, '{', JSON.stringify(doc.uiSchema))
    expect(pairReject.errors[0]?.message).toBe('Import is not JSON')
    const pairUi = importPair(doc, JSON.stringify(doc.dataSchema), 'nope')
    expect(pairUi.errors[0]?.message).toBe('Import is not JSON')
    const pairShape = importPair(doc, '[]', '{}')
    expect(pairShape.errors[0]?.message).toBe('Import needs a Data Schema and a UI Schema')
    const exported = exportDefinitionJson(doc)
    expect(JSON.parse(exported)).toMatchObject({ dataSchema: { properties: { city: { type: 'string' } } } })
    expect(exportPair(doc).schemaJson).toContain('"city"')
    const noisy = {
      ...doc,
      dataSchema: {
        ...doc.dataSchema,
        required: [],
        enum: [],
        allOf: [],
        anyOf: [],
        oneOf: [],
        notes: [],
        computed: [],
        totals: [],
        tagRules: [],
        examples: [],
      },
    }
    const normalised = normalizeDocument(noisy)
    for (const key of ['required', 'notes', 'computed', 'totals', 'tagRules']) {
      expect(normalised.dataSchema, key).not.toHaveProperty(key)
    }
    expect(normalised.dataSchema.allOf).toEqual([])
    expect(normalised.dataSchema.anyOf).toEqual([])
    expect(normalised.dataSchema.oneOf).toEqual([])
    expect(normalised.dataSchema.enum).toEqual([])
    expect(normalised.dataSchema.examples).toEqual([])
    expect(sameDocument(doc, { ...doc, dataSchema: { ...doc.dataSchema } })).toBe(true)
    const changed = addField(doc, { type: 'text', name: 'other', title: 'Other' }, free)
    expect(changed.ok).toBe(true)
    if (changed.ok) expect(sameDocument(doc, changed.doc)).toBe(false)
    expect(emittedDocument(doc, changed.ok ? changed.doc : doc, false)).toEqual(doc)
    const withGrid = { ...doc, gridLayouts: { lines: { id: 'g' } } }
    expect(emittedDocument(withGrid, withGrid, true).gridLayouts).toEqual({ lines: { id: 'g' } })
    const requiredDoc = setRequired(doc, '/city', true)
    expect(requiredDoc.ok).toBe(true)
    if (requiredDoc.ok) expect(normalizeDocument(requiredDoc.doc).dataSchema.required).toEqual(['city'])
    const nestedEmpty = normalizeDocument({
      ...doc,
      dataSchema: {
        ...doc.dataSchema,
        properties: {
          ...(doc.dataSchema.properties as Record<string, unknown>),
          tags: { type: 'array', items: { type: 'object', required: [] } },
        },
      },
    })
    const tags = (nestedEmpty.dataSchema.properties as Record<string, unknown>).tags as { items: Record<string, unknown> }
    expect(tags.items.required).toBeUndefined()
    const nestedRule = normalizeDocument({ ...doc, dataSchema: { ...doc.dataSchema, allOf: [{ required: [] }] } })
    expect(nestedRule.dataSchema.allOf).toEqual([{}])
    const badGrid = assessDocument(
      {
        dataSchema: { type: 'object', additionalProperties: false, properties: {} },
        uiSchema: { 'ui:loomtiq': { version: 1 } },
        gridLayouts: { g: { kind: 'nope' } },
      },
      { dirty: false },
    )
    expect(badGrid.errors.length).toBeGreaterThan(0)
    const unknownImport = importDefinition(
      doc,
      JSON.stringify({ dataSchema: doc.dataSchema, uiSchema: { ...doc.uiSchema, city: { 'ui:widget': 'supplierPicker' } } }),
    )
    expect(unknownImport.applied).toBe(false)
  })

  it('writes required-when-visible into the Data Schema and warns on a public lookup', () => {
    let doc = added('country')
    const city = addField(doc, { type: 'text', name: 'city', title: 'City' }, free)
    expect(city.ok).toBe(true)
    if (!city.ok) return
    doc = city.doc
    const when = setVisibleWhen(doc, '/city', { pointer: '/country', op: 'eq', value: 'IN' }, free)
    expect(when.ok).toBe(true)
    if (!when.ok) return
    const required = setRequiredWhenVisible(when.doc, '/city', true)
    expect(required.ok).toBe(true)
    if (!required.ok) return
    expect(required.doc.dataSchema.allOf).toEqual([
      { if: { properties: { country: { const: 'IN' } }, required: ['country'] }, then: { required: ['city'] } },
    ])
    const plain = plainUiSchema(required.doc.uiSchema)
    expect(plain['ui:loomtiq']).toBeUndefined()
    expect(plain['ui:order']).toEqual(['country', 'city'])
    const purpose = setPurpose(required.doc, 'submit', free)
    expect(purpose.ok).toBe(true)
    const money = addField(blankDocument(), { type: 'money', name: 'amount', currency: 'USD' }, free)
    expect(money.ok).toBe(true)
    if (!money.ok) return
    const message = setMessage(money.doc, '/amount', 'minimum', 'Too small')
    expect(message.ok).toBe(true)
    const select = setEnum(added(), '/city', ['north', 'south'], ['North', 'South'])
    expect(select.ok).toBe(true)
    const lookup = addField(
      blankDocument(),
      { type: 'lookup', name: 'supplier', lookup: { source: 'dataset:1', valueColumn: 'id', labelColumn: 'name' } },
      free,
    )
    expect(lookup.ok).toBe(true)
    if (!lookup.ok) return
    const warnings = assessDocument(lookup.doc, { audience: 'public', dirty: true }).warnings
    expect(warnings.some((warning) => warning.code === 'PUBLIC_LOOKUP')).toBe(true)
    expect(sampleRecord(money.doc.dataSchema).amount).toBe('0.01')
  })

  it('covers layout edits, lookup widgets, and public email rows', () => {
    const doc = added()
    const section = addSection(doc, 'Other', free)
    expect(section.ok).toBe(true)
    if (!section.ok) return
    expect(moveSection(section.doc, 'missing', 1, free).ok).toBe(false)
    expect(moveSection(section.doc, 's_main', -1, free).ok).toBe(false)
    const shifted = moveSection(section.doc, 's_2', -1, free)
    expect(shifted.ok).toBe(true)
    expect(setSectionColumns(doc, 's_main', 3, free).ok).toBe(true)
    expect(setSectionColumns(doc, 'missing', 2, free).ok).toBe(false)
    expect(setSteps(doc, true, free).ok).toBe(true)
    expect(setSteps(doc, false, fixed).ok).toBe(true)
    expect(setSpan(doc, '/city', 2, free).ok).toBe(true)
    expect(setDisplay(doc, '/city', 'text', free).ok).toBe(true)
    expect(setDisplay(doc, '/city', 'confidence', free).ok).toBe(false)
    expect(setSchemaWidget(doc, '/city', 'money', free).ok).toBe(false)
    expect(setOption(doc, '/city', 'rows', 4, free).ok).toBe(true)
    expect(setOption(doc, '/city', 'rows', undefined, free).ok).toBe(true)
    expect(setUiText(doc, '/city', 'ui:help', 'x'.repeat(501), free).ok).toBe(false)
    expect(setVisibleWhen(doc, '/city', { pointer: '/missing', op: 'filled' }, free).ok).toBe(false)
    expect(setVisibleWhen(doc, '/city', { pointer: '/city', op: 'eq' }, free).ok).toBe(false)
    expect(setRequiredWhenVisible(doc, '/city', true).ok).toBe(false)
    expect(setEnum(doc, '/city', ['a', 'a']).ok).toBe(false)
    expect(setEnum(added('qty', 'number'), '/qty', ['1']).ok).toBe(false)
    expect(setKeyword(doc, '/city', 'minimum', 1).ok).toBe(false)
    expect(setKeyword(doc, '/city', 'minLength', -1).ok).toBe(false)
    expect(setKeyword(doc, '/city', 'nope', 1).ok).toBe(false)
    expect(setMessage(doc, '/city', 'minLength', 'x'.repeat(201)).ok).toBe(false)
    expect(addField(doc, { type: 'money', name: 'amt' }, free).ok).toBe(false)
    const yen = addField(doc, { type: 'money', name: 'yen', currency: 'JPY' }, free)
    expect(yen.ok).toBe(true)
    if (yen.ok) {
      const properties = yen.doc.dataSchema.properties as { yen: { type: string; pattern: string; 'x-loomtiq': unknown } }
      expect(properties.yen).toMatchObject({
        type: 'string',
        pattern: decimalPattern(0),
        'x-loomtiq': { type: 'money', currency: 'JPY', scale: 0 },
      })
    }
    expect(addField(doc, { type: 'select', name: 'pick' }, free).ok).toBe(false)
    expect(addField(doc, { type: 'lines', name: 'rows' }, free).ok).toBe(false)
    expect(addField(doc, { type: 'lookup', name: 'who' }, free).ok).toBe(false)
    const lookup = addField(doc, { type: 'lookup', name: 'who', lookup: { source: 's', valueColumn: 'id', labelColumn: 'name' } }, free)
    expect(lookup.ok).toBe(true)
    if (lookup.ok) expect(setSchemaWidget(lookup.doc, '/who', 'dataset-lookup', free).ok).toBe(true)
    expect(addField(doc, { type: 'text', name: 'phone', pattern: '^[0-9]+$', format: 'email', widget: 'text' }, free).ok).toBe(true)
    expect(addSection(doc, '', free).ok).toBe(false)
    expect(removeField(doc, '/missing', free).ok).toBe(false)
    const readOnly = setReadOnly(doc, '/city', true)
    expect(readOnly.ok).toBe(true)
    if (readOnly.ok) expect(setReadOnly(readOnly.doc, '/city', false).ok).toBe(true)
    const empty = undoHistory({ past: [], present: doc, future: [] })
    expect(empty.present).toBe(doc)
    expect(redoHistory(empty).future).toEqual([])
    const keptLayouts = importDefinition(
      doc,
      JSON.stringify({ dataSchema: doc.dataSchema, uiSchema: doc.uiSchema, gridLayouts: { lines: { schemaVersion: 1, kind: 'grid', id: 'g', columns: [] } } }),
    )
    expect(keptLayouts.applied).toBe(true)
    if (keptLayouts.applied) expect(keptLayouts.doc.gridLayouts?.lines).toMatchObject({ id: 'g' })
    const email = addField(blankDocument(), { type: 'email', name: 'mail', title: 'Mail' }, free)
    expect(email.ok).toBe(true)
    if (!email.ok) return
    const lines = addField(email.doc, { type: 'lines', name: 'rows', lineColumn: 'sku', title: 'Rows' }, free)
    expect(lines.ok).toBe(true)
    if (!lines.ok) return
    const capped = setKeyword(lines.doc, '/rows', 'maxItems', 10)
    expect(capped.ok).toBe(true)
    if (!capped.ok) return
    const codes = assessDocument(lines.doc, {
      audience: 'public',
      dirty: false,
      namePatternError: 'bad pattern',
      extensions: [
        { name: 'longText', kind: 'palette' },
        { name: 'confidence', kind: 'display' },
        { name: 'password', kind: 'widget' },
        { name: 'phone', kind: 'widget' },
      ],
    })
    expect(codes.valid).toBe(false)
    expect(codes.errors.map((error) => `${error.code}:${error.pointer}`).sort()).toEqual([
      'EXTENSION_NAME:',
      'EXTENSION_NAME:',
      'EXTENSION_NAME:',
      'NAME_PATTERN:',
    ])
    expect(codes.errors.find((error) => error.code === 'NAME_PATTERN')?.message).toBe('bad pattern')
    expect(codes.warnings.map((warning) => warning.code).sort()).toEqual(['PUBLIC_EMAIL', 'PUBLIC_ROWS'])
    expect(codes.warnings.find((warning) => warning.code === 'PUBLIC_EMAIL')?.message).toBe(
      'A public form has an email field and no host-side verification note',
    )
    expect(codes.warnings.find((warning) => warning.code === 'PUBLIC_ROWS')?.message).toBe(
      'A public line-item grid allows more than 200 rows',
    )
    const noted = assessDocument(lines.doc, {
      audience: 'public',
      dirty: false,
      verificationNotes: { '/mail': 'The host verifies this address' },
    })
    expect(noted.warnings.map((warning) => warning.code)).toEqual(['PUBLIC_ROWS'])
    const blankNote = assessDocument(lines.doc, {
      audience: 'public',
      dirty: false,
      verificationNotes: { '/mail': '   ' },
    })
    expect(blankNote.warnings.map((warning) => warning.code)).toContain('PUBLIC_EMAIL')
    const cappedOnly = assessDocument(capped.doc, { audience: 'public', dirty: true })
    expect(cappedOnly.warnings.map((warning) => warning.code)).toEqual(['PUBLIC_EMAIL'])
    expect(cappedOnly.valid).toBe(true)
    const atLimit = setKeyword(lines.doc, '/rows', 'maxItems', 200)
    expect(atLimit.ok).toBe(true)
    if (atLimit.ok) {
      expect(assessDocument(atLimit.doc, { audience: 'public', dirty: false }).warnings.map((warning) => warning.code)).not.toContain(
        'PUBLIC_ROWS',
      )
    }
    const overLimit = setKeyword(lines.doc, '/rows', 'maxItems', 201)
    expect(overLimit.ok).toBe(true)
    if (overLimit.ok) {
      expect(assessDocument(overLimit.doc, { audience: 'public', dirty: false }).warnings.some((warning) => warning.code === 'PUBLIC_ROWS')).toBe(
        true,
      )
    }
    const nestedWarnings = assessDocument(
      {
        dataSchema: {
          type: 'object',
          properties: { person: { type: 'object', properties: { mail: { type: 'string', format: 'email' } } } },
        },
        uiSchema: {},
      },
      { audience: 'public', dirty: false },
    ).warnings
    expect(nestedWarnings.find((warning) => warning.code === 'PUBLIC_EMAIL')?.pointer).toBe('/person/mail')
    const stringList = assessDocument(
      {
        dataSchema: {
          type: 'object',
          additionalProperties: false,
          properties: { tags: { type: 'array', items: { type: 'string', format: 'email' } } },
        },
        uiSchema: {},
      },
      { audience: 'public', dirty: false },
    ).warnings
    expect(stringList.map((warning) => `${warning.code}:${warning.pointer}`)).toEqual(['PUBLIC_EMAIL:/tags/*'])
    const objectRows = assessDocument(
      {
        dataSchema: {
          type: 'object',
          additionalProperties: false,
          properties: { rows: { type: 'array', items: { type: 'object', additionalProperties: false } } },
        },
        uiSchema: {},
      },
      { audience: 'public', dirty: false },
    ).warnings
    expect(objectRows.map((warning) => warning.code)).toEqual(['PUBLIC_ROWS'])
    const propertyRows = assessDocument(
      {
        dataSchema: {
          type: 'object',
          additionalProperties: false,
          properties: { rows: { type: 'array', items: { additionalProperties: false, properties: { sku: { type: 'string' } } } } },
        },
        uiSchema: {},
      },
      { audience: 'public', dirty: false },
    ).warnings
    expect(propertyRows.map((warning) => warning.code)).toEqual(['PUBLIC_ROWS'])
    const notAnArray = assessDocument(
      {
        dataSchema: {
          type: 'object',
          additionalProperties: false,
          properties: { note: { type: 'object', additionalProperties: false, items: { type: 'object' } } },
        },
        uiSchema: {},
      },
      { audience: 'public', dirty: false },
    ).warnings
    expect(notAnArray.some((warning) => warning.code === 'PUBLIC_ROWS')).toBe(false)
    expect(() =>
      assessDocument(
        { dataSchema: { type: 'object', properties: { odd: true as unknown as Record<string, unknown> } }, uiSchema: {} },
        { audience: 'public', dirty: false },
      ),
    ).not.toThrow()
    const unknownWidget = assessDocument(
      {
        dataSchema: { type: 'object', properties: { city: { type: 'string' } } },
        uiSchema: { city: { 'ui:widget': 'supplierPicker' } },
      },
      { audience: 'internal', dirty: false, widgets: ['phone'] },
    )
    expect(unknownWidget.errors.some((error) => error.code === 'UNKNOWN_WIDGET')).toBe(true)
    const knownWidget = assessDocument(
      {
        dataSchema: { type: 'object', properties: { city: { type: 'string' } } },
        uiSchema: { city: { 'ui:loomtiq': { widget: 'phone' } } },
      },
      { audience: 'internal', dirty: false, widgets: ['phone'] },
    )
    expect(knownWidget.errors.some((error) => error.code === 'UNKNOWN_WIDGET')).toBe(false)
    const openRows = assessDocument(lines.doc, { audience: 'internal', dirty: false })
    expect(openRows.warnings).toEqual([])
    expect(assessDocument(lines.doc, { audience: 'public', dirty: false }).warnings.map((warning) => warning.code).sort()).toEqual([
      'PUBLIC_EMAIL',
      'PUBLIC_ROWS',
    ])
    expect(schemaWidgetChoices({ type: 'boolean' }, []).includes('switch')).toBe(true)
    expect(displayChoices({ type: 'string' }, []).includes('link')).toBe(true)
    const pair = addField(doc, { type: 'text', name: 'country', title: 'Country' }, free)
    expect(pair.ok).toBe(true)
    if (pair.ok) {
      expect(setVisibleWhen(pair.doc, '/city', { pointer: '/country', op: 'eq' }, free).ok).toBe(false)
      expect(setVisibleWhen(pair.doc, '/city', { pointer: '/country', op: 'in', value: 'nope' }, free).ok).toBe(false)
      expect(setVisibleWhen(pair.doc, '/city', { pointer: '/country', op: 'empty' }, free).ok).toBe(true)
    }
    expect(sampleRecord({
      type: 'object',
      properties: {
        when: { type: 'string', format: 'date' },
        at: { type: 'string', format: 'date-time' },
        mail: { type: 'string', format: 'email' },
        site: { type: 'string', format: 'uri' },
        flag: { type: 'boolean' },
        tags: { type: 'array', items: { type: 'string' } },
        nested: { type: 'object', properties: {} },
      },
    })).toMatchObject({
      when: '2026-01-15',
      at: '2026-01-15T00:00:00.000Z',
      mail: 'person@example.com',
      site: 'https://example.com',
      flag: false,
      tags: ['sample'],
    })
  })

  it('keeps combinators and host values when a document is imported and exported', () => {
    const doc = added()
    const city = { ...((doc.dataSchema.properties as Record<string, unknown>).city as Record<string, unknown>) }
    const cityUi = { ...((doc.uiSchema.city as Record<string, unknown>) ?? {}) }
    const payload = {
      dataSchema: {
        ...doc.dataSchema,
        allOf: [],
        properties: {
          ...(doc.dataSchema.properties as Record<string, unknown>),
          city: { ...city, 'x-host': { tagRules: [], required: [], box: {} } },
        },
      },
      uiSchema: {
        ...doc.uiSchema,
        city: { ...cityUi, 'ui:options': { computed: [], label: {} } },
      },
    }
    const imported = importDefinition(doc, JSON.stringify(payload))
    expect(imported.applied, imported.errors.map((error) => error.message).join('; ')).toBe(true)
    if (!imported.applied) return
    const exported = JSON.parse(exportDefinitionJson(imported.doc))
    expect(exported.dataSchema.allOf).toEqual([])
    expect(exported.dataSchema.properties.city['x-host']).toEqual({ tagRules: [], required: [], box: {} })
    expect(exported.uiSchema.city['ui:options']).toEqual({ computed: [], label: {} })

    const emptyAnyOf = importDefinition(doc, JSON.stringify({ dataSchema: { ...doc.dataSchema, anyOf: [] }, uiSchema: doc.uiSchema }))
    expect(emptyAnyOf.applied).toBe(false)
    expect(emptyAnyOf.tier).toBe('C')
    expect(emptyAnyOf.errors.map((error) => error.message)).toContain('Keyword "anyOf" is not supported')
    expect(emptyAnyOf.doc).toBe(doc)
    const emptyOneOf = importDefinition(doc, JSON.stringify({ dataSchema: { ...doc.dataSchema, oneOf: [] }, uiSchema: doc.uiSchema }))
    expect(emptyOneOf.applied).toBe(false)
    expect(emptyOneOf.tier).toBe('C')
    expect(emptyOneOf.errors.map((error) => error.message)).toContain('Keyword "oneOf" is not supported')
    expect(emptyOneOf.doc).toBe(doc)
  })

  it('round-trips empty arrays and objects inside default, const, enum, and examples', () => {
    const doc = added()
    const properties = doc.dataSchema.properties as Record<string, Record<string, unknown>>
    properties.city!.enum = []
    properties.city!.default = { notes: [], tag: {} }
    properties.city!.const = { notes: [] }
    properties.city!.examples = [[], { notes: [] }]
    const exported = JSON.parse(exportDefinitionJson(doc))
    expect(exported.dataSchema.properties.city!.enum).toEqual([])
    expect(exported.dataSchema.properties.city!.default).toEqual({ notes: [], tag: {} })
    expect(exported.dataSchema.properties.city!.const).toEqual({ notes: [] })
    expect(exported.dataSchema.properties.city!.examples).toEqual([[], { notes: [] }])
    expect(JSON.parse(exportDefinitionJson(exported))).toEqual(exported)
  })

  it('rejects a pattern the host regExp is not asked to compile inside the document', () => {
    const doc = added()
    expect(setKeyword(doc, '/city', 'pattern', 'a'.repeat(301)).ok).toBe(false)
    expect(setKeyword(doc, '/city', 'format', 'not-a-format').ok).toBe(false)
    const kept = setKeyword(doc, '/city', 'minLength', 2)
    expect(kept.ok).toBe(true)
  })
})
