import {
  BUILTIN_FORMATS,
  DRAFT_07,
  LIMITS,
  classifyDisplay,
  classifySchemaWidget,
  classifyRjsfWidget,
  currencyScale,
  decimalPattern,
  fieldKind,
  isSiblingOrAncestor,
} from '@loomtiq/schema-core'
import { fieldNameIssue } from './names.js'
import { clone, fieldNameOf, isRecord, readOwn } from './tree.js'
import type { BuiltInFieldType, DesignerDoc } from './types.js'
import { propertySchema } from './view.js'

const BUILTIN_FORMAT_SET = new Set<string>(BUILTIN_FORMATS)

export interface EditOptions {
  schemaMode?: 'free' | 'fixed'
  namePattern?: RegExp
  formats?: readonly string[]
  widgets?: readonly string[]
  displays?: readonly string[]
}

export type EditResult = { ok: true; doc: DesignerDoc } | { ok: false; message: string }

export interface LookupInput {
  source: string
  valueColumn: string
  labelColumn: string
}

export interface AddFieldInput {
  type: BuiltInFieldType
  name: string
  title?: string
  sectionId?: string
  enumValues?: readonly string[]
  enumLabels?: readonly string[]
  currency?: string
  /** Decimal places of a `decimal` field. */
  scale?: number
  pattern?: string
  format?: string
  widget?: string
  schemaWidget?: string
  lookup?: LookupInput
  lineColumn?: string
}

export interface VisibleWhenInput {
  pointer: string
  op: 'eq' | 'ne' | 'in' | 'filled' | 'empty'
  value?: unknown
}

const STRING_KEYS = new Set(['minLength', 'maxLength', 'pattern', 'format'])
const NUMBER_KEYS = new Set(['minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf'])
const ARRAY_KEYS = new Set(['minItems', 'maxItems'])

export function blankDocument(): DesignerDoc {
  return {
    dataSchema: {
      $schema: DRAFT_07,
      type: 'object',
      additionalProperties: false,
      properties: {},
      'x-loomtiq': { version: 1 },
    },
    uiSchema: {
      'ui:order': [],
      'ui:loomtiq': { version: 1, sections: [{ id: 's_main', title: 'Main', columns: 1, fields: [] }] },
    },
  }
}

export function addField(doc: DesignerDoc, input: AddFieldInput, options: EditOptions = {}): EditResult {
  if (options.schemaMode === 'fixed') return fail('The field list is fixed')
  const nameIssue = fieldNameIssue(input.name, options.namePattern)
  if (nameIssue) return fail(nameIssue)
  if (propertySchema(doc, `/${input.name}`)) return fail(`A field named "${input.name}" already exists`)
  const titleIssue = checkLength(input.title, LIMITS.maxLabelLength, 'Title')
  if (titleIssue) return fail(titleIssue)
  const built = buildProperty(input, options)
  if (!built.ok) return built
  const next = clone(doc)
  const properties = ensureProperties(next)
  properties[input.name] = built.schema
  const ui = ensureFieldUi(next, input.name)
  if (built.ui) Object.assign(ui, built.ui)
  if (built.lmtq) ui['ui:loomtiq'] = { ...(isRecord(ui['ui:loomtiq']) ? ui['ui:loomtiq'] : {}), ...built.lmtq }
  placePointer(next, `/${input.name}`, input.sectionId)
  return ok(next)
}

export function removeField(doc: DesignerDoc, pointer: string, options: EditOptions = {}): EditResult {
  if (options.schemaMode === 'fixed') return fail('The field list is fixed')
  const name = fieldNameOf(pointer)
  if (!name || !propertySchema(doc, pointer)) return fail('This field is not in the Data Schema')
  const next = clone(doc)
  const properties = readOwn(next.dataSchema, 'properties')
  if (isRecord(properties)) Reflect.deleteProperty(properties, name)
  const required = readOwn(next.dataSchema, 'required')
  if (Array.isArray(required)) {
    const kept = required.filter((item) => item !== name)
    if (kept.length === 0) delete next.dataSchema.required
    else next.dataSchema.required = kept
  }
  Reflect.deleteProperty(next.uiSchema, name)
  stripAllOf(next.dataSchema, name)
  for (const section of sectionRecords(next)) {
    if (!Array.isArray(section.fields)) continue
    section.fields = section.fields.filter((field) => field !== pointer)
  }
  clearVisibleWhen(next, pointer)
  syncOrder(next)
  return ok(next)
}

export function addSection(doc: DesignerDoc, title: string, options: EditOptions = {}): EditResult {
  void options
  const titleIssue = checkLength(title, LIMITS.maxLabelLength, 'Section title')
  if (titleIssue) return fail(titleIssue)
  if (title.trim() === '') return fail('Section title is empty')
  const next = clone(doc)
  const root = ensureRoot(next)
  const sections = root.sections as Record<string, unknown>[]
  const id = nextSectionId(sections)
  sections.push({ id, title: title.trim(), columns: 1, fields: [] })
  return ok(next)
}

export function moveSection(doc: DesignerDoc, sectionId: string, direction: -1 | 1, options: EditOptions = {}): EditResult {
  void options
  const next = clone(doc)
  const sections = sectionRecords(next)
  const index = sections.findIndex((section) => section.id === sectionId)
  const target = index + direction
  if (index < 0 || target < 0 || target >= sections.length) return fail('That section cannot move further')
  const root = ensureRoot(next)
  const list = root.sections as unknown[]
  const [item] = list.splice(index, 1)
  list.splice(target, 0, item)
  syncOrder(next)
  return ok(next)
}

export function setSectionColumns(doc: DesignerDoc, sectionId: string, columns: 1 | 2 | 3, options: EditOptions = {}): EditResult {
  void options
  const next = clone(doc)
  const section = sectionRecords(next).find((item) => item.id === sectionId)
  if (!section) return fail('This section is not in the form')
  section.columns = columns
  return ok(next)
}

export function moveField(doc: DesignerDoc, pointer: string, sectionId: string, index: number, options: EditOptions = {}): EditResult {
  void options
  if (!propertySchema(doc, pointer)) return fail('This field is not in the Data Schema')
  const next = clone(doc)
  const sections = sectionRecords(next)
  const section = sections.find((item) => item.id === sectionId)
  if (!section || !Array.isArray(section.fields)) return fail('This section is not in the form')
  for (const item of sections) {
    if (Array.isArray(item.fields)) item.fields = item.fields.filter((field) => field !== pointer)
  }
  const fields = section.fields as string[]
  const at = Math.max(0, Math.min(index, fields.length))
  fields.splice(at, 0, pointer)
  syncOrder(next)
  return ok(next)
}

export function setRequired(doc: DesignerDoc, pointer: string, required: boolean): EditResult {
  const name = fieldNameOf(pointer)
  if (!name || !propertySchema(doc, pointer)) return fail('This field is not in the Data Schema')
  const next = clone(doc)
  const list = Array.isArray(next.dataSchema.required) ? next.dataSchema.required.filter((item): item is string => typeof item === 'string') : []
  const without = list.filter((item) => item !== name)
  next.dataSchema.required = required ? [...without, name] : without
  if (!required && without.length === 0) delete next.dataSchema.required
  return ok(next)
}

export function setReadOnly(doc: DesignerDoc, pointer: string, value: boolean): EditResult {
  const next = clone(doc)
  const schema = propertySchema(next, pointer)
  if (!schema) return fail('This field is not in the Data Schema')
  if (value) schema.readOnly = true
  else delete schema.readOnly
  return ok(next)
}

export function setKeyword(
  doc: DesignerDoc,
  pointer: string,
  keyword: string,
  value: unknown,
  options: EditOptions = {},
): EditResult {
  const schema = propertySchema(doc, pointer)
  if (!schema) return fail('This field is not in the Data Schema')
  if (!STRING_KEYS.has(keyword) && !NUMBER_KEYS.has(keyword) && !ARRAY_KEYS.has(keyword)) {
    return fail('This constraint is not editable here')
  }
  const type = schemaType(schema)
  if (value === undefined) {
    const next = clone(doc)
    const node = propertySchema(next, pointer)
    if (node) Reflect.deleteProperty(node, keyword)
    return ok(next)
  }
  if (STRING_KEYS.has(keyword) && type !== 'string') return fail('This constraint does not apply to this field')
  if (NUMBER_KEYS.has(keyword) && type !== 'number' && type !== 'integer') return fail('This constraint does not apply to this field')
  if (ARRAY_KEYS.has(keyword) && type !== 'array') return fail('This constraint does not apply to this field')
  if (keyword === 'pattern') {
    if (typeof value !== 'string' || value.length === 0) return fail('Pattern is empty')
    if (value.length > LIMITS.maxPatternLength) return fail('Pattern is longer than 300 characters')
  } else if (keyword === 'format') {
    if (typeof value !== 'string' || value.length === 0) return fail('Format is empty')
    const known = new Set<string>([...BUILTIN_FORMAT_SET, ...(options.formats ?? [])])
    if (!known.has(value)) return fail(`Format "${value}" is not registered`)
  } else if (keyword === 'minLength' || keyword === 'maxLength' || keyword === 'minItems' || keyword === 'maxItems') {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) return fail('This constraint needs a whole number that is at least 0')
  } else if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fail('This constraint needs a finite number')
  } else if (keyword === 'multipleOf' && value <= 0) {
    return fail('multipleOf must be greater than 0')
  }
  const next = clone(doc)
  const node = propertySchema(next, pointer)
  if (!node) return fail('This field is not in the Data Schema')
  node[keyword] = value
  return ok(next)
}

export function setEnum(doc: DesignerDoc, pointer: string, values: readonly string[], labels?: readonly string[]): EditResult {
  const schema = propertySchema(doc, pointer)
  if (!schema) return fail('This field is not in the Data Schema')
  if (schemaType(schema) !== 'string') return fail('Allowed values apply to text fields')
  if (values.some((value) => value === '')) return fail('An allowed value is empty')
  if (new Set(values).size !== values.length) return fail('Allowed values must be unique')
  if (labels && labels.length !== values.length) return fail('Each allowed value needs one label')
  const next = clone(doc)
  const node = propertySchema(next, pointer)
  if (!node) return fail('This field is not in the Data Schema')
  if (values.length === 0) {
    delete node.enum
    const ui = ensureFieldUi(next, fieldNameOf(pointer) ?? '')
    Reflect.deleteProperty(ui, 'ui:enumNames')
    return ok(next)
  }
  node.enum = [...values]
  const ui = ensureFieldUi(next, fieldNameOf(pointer) ?? '')
  if (labels) ui['ui:enumNames'] = [...labels]
  else Reflect.deleteProperty(ui, 'ui:enumNames')
  if (!isRecord(ui['ui:widget']) && ui['ui:widget'] === undefined) ui['ui:widget'] = 'select'
  return ok(next)
}

export function setMessage(doc: DesignerDoc, pointer: string, keyword: string, text: string | undefined): EditResult {
  if (!propertySchema(doc, pointer)) return fail('This field is not in the Data Schema')
  if (text !== undefined && text.length > LIMITS.maxMessageLength) return fail('A message is longer than 200 characters')
  if (keyword.length === 0) return fail('A message needs a keyword')
  const next = clone(doc)
  const schema = propertySchema(next, pointer)
  if (!schema) return fail('This field is not in the Data Schema')
  const extension = isRecord(schema['x-loomtiq']) ? { ...schema['x-loomtiq'] } : {}
  const messages = isRecord(extension.messages) ? { ...extension.messages } : {}
  if (text === undefined || text === '') Reflect.deleteProperty(messages, keyword)
  else messages[keyword] = text
  if (Object.keys(messages).length === 0) delete extension.messages
  else extension.messages = messages
  if (Object.keys(extension).length === 0) Reflect.deleteProperty(schema, 'x-loomtiq')
  else schema['x-loomtiq'] = extension
  return ok(next)
}

export function setUiText(
  doc: DesignerDoc,
  pointer: string,
  key: 'ui:title' | 'ui:help' | 'ui:placeholder' | 'ui:widget',
  value: string | undefined,
  options: EditOptions = {},
): EditResult {
  const limit = key === 'ui:title' ? LIMITS.maxLabelLength : key === 'ui:help' ? LIMITS.maxHelpLength : key === 'ui:placeholder' ? LIMITS.maxPlaceholderLength : 80
  if (value !== undefined && value.length > limit) return fail('This text is too long')
  const name = fieldNameOf(pointer)
  if (!name || !propertySchema(doc, pointer)) return fail('This field is not in the Data Schema')
  if (key === 'ui:widget' && value !== undefined) {
    const schema = propertySchema(doc, pointer)
    const issue = schema ? classifyRjsfWidget(value, schema, new Set(options.widgets ?? [])) : undefined
    if (issue) return fail(issue.message)
  }
  const next = clone(doc)
  const ui = ensureFieldUi(next, name)
  if (value === undefined || value === '') Reflect.deleteProperty(ui, key)
  else ui[key] = value
  if (key === 'ui:widget' && value !== undefined && isRecord(ui['ui:loomtiq'])) Reflect.deleteProperty(ui['ui:loomtiq'], 'widget')
  return ok(next)
}

export function setSchemaWidget(doc: DesignerDoc, pointer: string, widget: string | undefined, options: EditOptions = {}): EditResult {
  const schema = propertySchema(doc, pointer)
  const name = fieldNameOf(pointer)
  if (!schema || !name) return fail('This field is not in the Data Schema')
  if (widget !== undefined) {
    const issue = classifySchemaWidget(widget, schema, new Set(options.widgets ?? []))
    if (issue) return fail(issue.message)
    if (widget === 'dataset-lookup' && !lookupReady(schema, doc, name)) return fail('Lookup settings are incomplete')
  }
  const next = clone(doc)
  const ui = ensureFieldUi(next, name)
  const lmtq = isRecord(ui['ui:loomtiq']) ? { ...ui['ui:loomtiq'] } : {}
  if (widget === undefined) delete lmtq.widget
  else {
    lmtq.widget = widget
    Reflect.deleteProperty(ui, 'ui:widget')
  }
  if (Object.keys(lmtq).length === 0) Reflect.deleteProperty(ui, 'ui:loomtiq')
  else ui['ui:loomtiq'] = lmtq
  return ok(next)
}

export interface LookupSettings {
  source: string
  valueColumn: string
  labelColumn: string
  extraColumns?: readonly string[]
  pageSize?: 10 | 25 | 50
  filter?: { column: string; fromPointer: string }
  allowFreeText?: boolean
}

/** Writes the server lookup and the widget lookup together so they cannot drift. */
export function setLookupSettings(doc: DesignerDoc, pointer: string, settings: LookupSettings): EditResult {
  const schema = propertySchema(doc, pointer)
  const name = fieldNameOf(pointer)
  if (!schema || !name) return fail('This field is not in the Data Schema')
  const kind = fieldKind(schema)
  if (kind !== 'string' && kind !== 'number' && kind !== 'integer') return fail('Lookup applies to text or number fields')
  const source = settings.source.trim()
  const valueColumn = settings.valueColumn.trim()
  const labelColumn = settings.labelColumn.trim()
  if (source.length < 1 || source.length > LIMITS.maxSourceIdLength) return fail('Lookup needs a data source')
  if (valueColumn.length < 1) return fail('Lookup needs a value column')
  if (labelColumn.length < 1) return fail('Lookup needs a label column')
  const extra = (settings.extraColumns ?? []).map((item) => item.trim()).filter((item) => item !== '')
  if (extra.length > LIMITS.maxExtraColumns) return fail('Extra dropdown columns are limited to 4')
  if (new Set(extra).size !== extra.length) return fail('Extra dropdown columns must be unique')
  const pageSize = settings.pageSize
  let filter: { column: string; fromPointer: string } | undefined
  if (settings.filter) {
    const column = settings.filter.column.trim()
    const fromPointer = settings.filter.fromPointer
    if (column === '' || !fromPointer.startsWith('/')) return fail('A lookup filter needs a column and a field')
    if (!isSiblingOrAncestor(pointer, fromPointer) || !schemaAtPointer(doc, fromPointer)) {
      return fail('This pointer must be a sibling or ancestor-level field')
    }
    filter = { column, fromPointer }
  }
  const next = clone(doc)
  const target = propertySchema(next, pointer)
  if (!target) return fail('This field is not in the Data Schema')
  const extension = isRecord(target['x-loomtiq']) ? { ...target['x-loomtiq'] } : {}
  const dataLookup: Record<string, unknown> = { source, valueColumn }
  if (filter) dataLookup.filter = filter
  if (settings.allowFreeText === true) dataLookup.allowFreeText = true
  extension.lookup = dataLookup
  target['x-loomtiq'] = extension
  const ui = ensureFieldUi(next, name)
  const lmtq = isRecord(ui['ui:loomtiq']) ? { ...ui['ui:loomtiq'] } : {}
  lmtq.widget = 'dataset-lookup'
  lmtq.source = source
  lmtq.valueColumn = valueColumn
  lmtq.labelColumn = labelColumn
  if (extra.length > 0) lmtq.extraColumns = extra
  else delete lmtq.extraColumns
  if (pageSize === 25 || pageSize === 50) lmtq.pageSize = pageSize
  else delete lmtq.pageSize
  if (filter) lmtq.filter = filter
  else delete lmtq.filter
  if (settings.allowFreeText === true) lmtq.allowFreeText = true
  else delete lmtq.allowFreeText
  ui['ui:loomtiq'] = lmtq
  if (ui['ui:widget'] === 'dataset-lookup') Reflect.deleteProperty(ui, 'ui:widget')
  return ok(next)
}

export function setDisplay(doc: DesignerDoc, pointer: string, display: string | undefined, options: EditOptions = {}): EditResult {
  const schema = propertySchema(doc, pointer)
  const name = fieldNameOf(pointer)
  if (!schema || !name) return fail('This field is not in the Data Schema')
  if (display !== undefined) {
    const issue = classifyDisplay(display, schema, new Set(options.displays ?? []))
    if (issue) return fail(issue.message)
  }
  return patchLoomtiq(doc, name, 'display', display)
}

export function setSpan(doc: DesignerDoc, pointer: string, span: 1 | 2 | 3 | undefined, options: EditOptions = {}): EditResult {
  void options
  const name = fieldNameOf(pointer)
  if (!name || !propertySchema(doc, pointer)) return fail('This field is not in the Data Schema')
  return patchLoomtiq(doc, name, 'span', span)
}

export function setVisibleWhen(
  doc: DesignerDoc,
  pointer: string,
  when: VisibleWhenInput | undefined,
  options: EditOptions = {},
): EditResult {
  void options
  const name = fieldNameOf(pointer)
  if (!name || !propertySchema(doc, pointer)) return fail('This field is not in the Data Schema')
  if (when) {
    if (!propertySchema(doc, when.pointer)) return fail('This pointer is not in the Data Schema')
    if (!isSiblingOrAncestor(pointer, when.pointer)) return fail('This pointer must be a sibling or ancestor-level field')
    if ((when.op === 'eq' || when.op === 'ne') && when.value === undefined) return fail('This condition needs a value')
    if (when.op === 'in' && !Array.isArray(when.value)) return fail('This condition needs a list of values')
  }
  const next = clone(doc)
  const ui = ensureFieldUi(next, name)
  const lmtq = isRecord(ui['ui:loomtiq']) ? { ...ui['ui:loomtiq'] } : {}
  if (!when) delete lmtq.visibleWhen
  else {
    const written: Record<string, unknown> = { pointer: when.pointer, op: when.op }
    if (when.op !== 'filled' && when.op !== 'empty') written.value = when.value
    lmtq.visibleWhen = written
  }
  if (Object.keys(lmtq).length === 0) Reflect.deleteProperty(ui, 'ui:loomtiq')
  else ui['ui:loomtiq'] = lmtq
  return ok(next)
}

export function setRequiredWhenVisible(doc: DesignerDoc, pointer: string, enabled: boolean): EditResult {
  const name = fieldNameOf(pointer)
  const schema = propertySchema(doc, pointer)
  if (!name || !schema) return fail('This field is not in the Data Schema')
  const ui = isRecord(doc.uiSchema[name]) ? doc.uiSchema[name] : undefined
  const lmtq = ui && isRecord(ui['ui:loomtiq']) ? ui['ui:loomtiq'] : undefined
  const when = lmtq && isRecord(lmtq.visibleWhen) ? lmtq.visibleWhen : undefined
  const next = clone(doc)
  stripRequiredWhen(next.dataSchema, name)
  if (!enabled) return ok(next)
  if (!when || typeof when.pointer !== 'string' || typeof when.op !== 'string') return fail('Set visible when before requiring it')
  const condition = conditionFor(when)
  if (!condition) return fail('Required when visible supports eq, in, and filled')
  const required = setRequired(next, pointer, false)
  if (!required.ok) return required
  const base = required.doc
  const list = Array.isArray(base.dataSchema.allOf) ? [...base.dataSchema.allOf] : []
  list.push({ if: condition, then: { required: [name] } })
  base.dataSchema.allOf = list
  return ok(base)
}

export function setPurpose(doc: DesignerDoc, purpose: 'edit' | 'submit', options: EditOptions = {}): EditResult {
  void options
  const next = clone(doc)
  const root = ensureRoot(next)
  root.purpose = purpose
  return ok(next)
}

export function setSteps(doc: DesignerDoc, steps: boolean, options: EditOptions = {}): EditResult {
  void options
  const next = clone(doc)
  const root = ensureRoot(next)
  if (steps) root.steps = true
  else delete root.steps
  return ok(next)
}

export function setOption(doc: DesignerDoc, pointer: string, key: string, value: unknown, options: EditOptions = {}): EditResult {
  void options
  const name = fieldNameOf(pointer)
  if (!name || !propertySchema(doc, pointer)) return fail('This field is not in the Data Schema')
  if (!/^[A-Za-z][A-Za-z0-9]{0,40}$/.test(key)) return fail('This option name is not editable')
  const next = clone(doc)
  const ui = ensureFieldUi(next, name)
  const current = isRecord(ui['ui:options']) ? { ...ui['ui:options'] } : {}
  if (value === undefined || value === '') Reflect.deleteProperty(current, key)
  else current[key] = value
  if (Object.keys(current).length === 0) Reflect.deleteProperty(ui, 'ui:options')
  else ui['ui:options'] = current
  return ok(next)
}

type BuiltProperty =
  | { ok: true; schema: Record<string, unknown>; ui?: Record<string, unknown>; lmtq?: Record<string, unknown> }
  | { ok: false; message: string }

function buildProperty(input: AddFieldInput, options: EditOptions): BuiltProperty {
  const title = input.title && input.title.trim() !== '' ? { title: input.title.trim() } : {}
  if (input.type === 'text') return textProperty(input, options, title)
  if (input.type === 'longText') return { ok: true, schema: { type: 'string', ...title }, ui: { 'ui:widget': 'textarea' } }
  if (input.type === 'number') return { ok: true, schema: { type: 'number', ...title } }
  if (input.type === 'integer') return { ok: true, schema: { type: 'integer', ...title } }
  if (input.type === 'boolean') return { ok: true, schema: { type: 'boolean', ...title } }
  if (input.type === 'date') return { ok: true, schema: { type: 'string', format: 'date', ...title }, ui: { 'ui:widget': 'date' } }
  if (input.type === 'dateTime') {
    return { ok: true, schema: { type: 'string', format: 'date-time', ...title }, ui: { 'ui:widget': 'datetime' } }
  }
  if (input.type === 'email') return { ok: true, schema: { type: 'string', format: 'email', ...title }, ui: { 'ui:widget': 'email' } }
  if (input.type === 'url') {
    return {
      ok: true,
      schema: { type: 'string', format: 'uri', pattern: '^https?://', ...title },
      ui: { 'ui:widget': 'uri' },
    }
  }
  if (input.type === 'select') {
    const values = input.enumValues ?? []
    if (values.length === 0) return fail('Select needs at least one allowed value')
    if (values.some((value) => value === '') || new Set(values).size !== values.length) return fail('Allowed values must be unique and not empty')
    const ui: Record<string, unknown> = { 'ui:widget': 'select' }
    if (input.enumLabels && input.enumLabels.length === values.length) ui['ui:enumNames'] = [...input.enumLabels]
    return { ok: true, schema: { type: 'string', enum: [...values], ...title }, ui }
  }
  if (input.type === 'money') {
    const scale = currencyScale(input.currency)
    if (scale === undefined) return fail('Money needs a currency code from the currency table')
    // Money is a decimal string. The pattern and the scale follow the currency, for example 2 for USD and 0 for JPY.
    return {
      ok: true,
      schema: {
        type: 'string',
        pattern: decimalPattern(scale),
        ...title,
        'x-loomtiq': { type: 'money', currency: input.currency, scale },
      },
      lmtq: { widget: 'money' },
    }
  }
  if (input.type === 'decimal') {
    const scale = input.scale
    if (scale === undefined || !Number.isInteger(scale) || scale < 0 || scale > LIMITS.maxDecimalScale) {
      return fail(`A decimal field needs a scale from 0 to ${LIMITS.maxDecimalScale}`)
    }
    return {
      ok: true,
      schema: { type: 'string', pattern: decimalPattern(scale), ...title, 'x-loomtiq': { type: 'decimal', scale } },
    }
  }
  if (input.type === 'lookup') {
    const lookup = input.lookup
    if (!lookup || lookup.source === '' || lookup.valueColumn === '' || lookup.labelColumn === '') {
      return fail('Lookup needs a source, a value column, and a label column')
    }
    return {
      ok: true,
      schema: { type: 'string', ...title, 'x-loomtiq': { lookup: { source: lookup.source, valueColumn: lookup.valueColumn } } },
      lmtq: { widget: 'dataset-lookup', source: lookup.source, valueColumn: lookup.valueColumn, labelColumn: lookup.labelColumn },
    }
  }
  if (input.type === 'lines') {
    const columnIssue = input.lineColumn ? fieldNameIssue(input.lineColumn, options.namePattern) : 'Line items need a column name'
    if (columnIssue) return fail(columnIssue)
    const column = input.lineColumn ?? ''
    return {
      ok: true,
      schema: {
        type: 'array',
        ...title,
        items: { type: 'object', additionalProperties: false, properties: { [column]: { type: 'string', title: column } } },
      },
      lmtq: { grid: { columns: [{ field: column }] } },
    }
  }
  return fail('This field type is not available')
}

function textProperty(input: AddFieldInput, options: EditOptions, title: Record<string, unknown>): BuiltProperty {
  const schema: Record<string, unknown> = { type: 'string', ...title }
  if (input.pattern) {
    if (input.pattern.length > LIMITS.maxPatternLength) return fail('Pattern is longer than 300 characters')
    schema.pattern = input.pattern
  }
  if (input.format) {
    const known = new Set<string>([...BUILTIN_FORMAT_SET, ...(options.formats ?? [])])
    if (!known.has(input.format)) return fail(`Format "${input.format}" is not registered`)
    schema.format = input.format
  }
  const ui: Record<string, unknown> = {}
  if (input.widget) ui['ui:widget'] = input.widget
  const lmtq = input.schemaWidget ? { widget: input.schemaWidget } : undefined
  return { ok: true, schema, ui: Object.keys(ui).length > 0 ? ui : undefined, lmtq }
}

function conditionFor(when: Record<string, unknown>): Record<string, unknown> | undefined {
  if (typeof when.pointer !== 'string') return undefined
  const name = fieldNameOf(when.pointer)
  if (!name) return undefined
  if (when.op === 'eq') return { properties: { [name]: { const: when.value } }, required: [name] }
  if (when.op === 'in' && Array.isArray(when.value)) return { properties: { [name]: { enum: [...when.value] } }, required: [name] }
  if (when.op === 'filled') return { properties: { [name]: { minLength: 1 } }, required: [name] }
  return undefined
}

function stripRequiredWhen(schema: Record<string, unknown>, name: string): void {
  if (!Array.isArray(schema.allOf)) return
  const kept = schema.allOf.filter((branch) => {
    if (!isRecord(branch) || !isRecord(branch.then)) return true
    const required = branch.then.required
    return !(Array.isArray(required) && required.length === 1 && required[0] === name)
  })
  if (kept.length === 0) delete schema.allOf
  else schema.allOf = kept
}

function stripAllOf(schema: Record<string, unknown>, name: string): void {
  stripRequiredWhen(schema, name)
}

function clearVisibleWhen(doc: DesignerDoc, pointer: string): void {
  for (const key of Object.keys(doc.uiSchema)) {
    const node = readOwn(doc.uiSchema, key)
    if (!isRecord(node) || !isRecord(node['ui:loomtiq'])) continue
    const lmtq = node['ui:loomtiq']
    if (!isRecord(lmtq.visibleWhen)) continue
    if (lmtq.visibleWhen.pointer === pointer) delete lmtq.visibleWhen
  }
}

function lookupReady(schema: Record<string, unknown>, doc: DesignerDoc, name: string): boolean {
  const data = isRecord(schema['x-loomtiq']) && isRecord(schema['x-loomtiq'].lookup) ? schema['x-loomtiq'].lookup : undefined
  const ui = isRecord(doc.uiSchema[name]) && isRecord(doc.uiSchema[name]['ui:loomtiq']) ? doc.uiSchema[name]['ui:loomtiq'] : undefined
  if (!data || !ui) return false
  return typeof data.source === 'string' && typeof data.valueColumn === 'string' && typeof ui.labelColumn === 'string' && ui.source === data.source && ui.valueColumn === data.valueColumn
}

function patchLoomtiq(doc: DesignerDoc, name: string, key: string, value: unknown): EditResult {
  const next = clone(doc)
  const ui = ensureFieldUi(next, name)
  const lmtq = isRecord(ui['ui:loomtiq']) ? { ...ui['ui:loomtiq'] } : {}
  if (value === undefined) Reflect.deleteProperty(lmtq, key)
  else lmtq[key] = value
  if (Object.keys(lmtq).length === 0) Reflect.deleteProperty(ui, 'ui:loomtiq')
  else ui['ui:loomtiq'] = lmtq
  return ok(next)
}

export function placeSection(doc: DesignerDoc, sectionId: string, index: number, options: EditOptions = {}): EditResult {
  void options
  const next = clone(doc)
  const root = ensureRoot(next)
  const list = root.sections as Record<string, unknown>[]
  const from = list.findIndex((section) => section.id === sectionId)
  if (from < 0) return fail('This section is not in the form')
  const to = Math.max(0, Math.min(index, list.length - 1))
  if (from === to) return fail('That section cannot move further')
  const item = list[from]
  if (!item) return fail('This section is not in the form')
  list.splice(from, 1)
  list.splice(to, 0, item)
  syncOrder(next)
  return ok(next)
}

function ensureProperties(doc: DesignerDoc): Record<string, unknown> {
  if (!isRecord(doc.dataSchema.properties)) doc.dataSchema.properties = {}
  return doc.dataSchema.properties as Record<string, unknown>
}

function schemaAtPointer(doc: DesignerDoc, pointer: string): Record<string, unknown> | undefined {
  if (!pointer.startsWith('/')) return undefined
  let current: unknown = doc.dataSchema
  for (const segment of pointer.split('/').slice(1)) {
    if (!isRecord(current) || !isRecord(current.properties)) return undefined
    const name = decodeURIComponent(segment.replace(/~1/g, '/').replace(/~0/g, '~'))
    if (name === '__proto__' || name === 'constructor' || name === 'prototype') return undefined
    current = readOwn(current.properties, name)
  }
  return isRecord(current) ? current : undefined
}

function ensureFieldUi(doc: DesignerDoc, name: string): Record<string, unknown> {
  if (!isRecord(doc.uiSchema[name])) doc.uiSchema[name] = {}
  return doc.uiSchema[name] as Record<string, unknown>
}

function ensureRoot(doc: DesignerDoc): Record<string, unknown> {
  if (!isRecord(doc.uiSchema['ui:loomtiq'])) {
    doc.uiSchema['ui:loomtiq'] = { version: 1, sections: [{ id: 's_main', title: 'Main', columns: 1, fields: [] }] }
  }
  const root = doc.uiSchema['ui:loomtiq'] as Record<string, unknown>
  if (!Array.isArray(root.sections)) root.sections = [{ id: 's_main', title: 'Main', columns: 1, fields: [] }]
  return root
}

function placePointer(doc: DesignerDoc, pointer: string, sectionId: string | undefined): void {
  const root = ensureRoot(doc)
  const sections = root.sections as Record<string, unknown>[]
  const found = sections.find((section) => section.id === sectionId) ?? sections[0]
  if (!found) return
  const fields = (Array.isArray(found.fields) ? found.fields : []) as string[]
  found.fields = fields
  if (!fields.includes(pointer)) fields.push(pointer)
  syncOrder(doc)
}

function sectionRecords(doc: DesignerDoc): Record<string, unknown>[] {
  const root = readOwn(doc.uiSchema, 'ui:loomtiq')
  if (!isRecord(root) || !Array.isArray(root.sections)) return []
  return root.sections.filter(isRecord)
}

function syncOrder(doc: DesignerDoc): void {
  const names: string[] = []
  for (const section of sectionRecords(doc)) {
    if (!Array.isArray(section.fields)) continue
    for (const field of section.fields) {
      if (typeof field === 'string') names.push(field.startsWith('/') ? field.slice(1) : field)
    }
  }
  doc.uiSchema['ui:order'] = names
}

function nextSectionId(sections: readonly Record<string, unknown>[]): string {
  const ids = new Set(sections.map((section) => section.id))
  let n = sections.length + 1
  while (ids.has(`s_${n}`)) n += 1
  return `s_${n}`
}

function schemaType(schema: Record<string, unknown>): string | undefined {
  const type = schema.type
  if (typeof type === 'string') return type
  if (Array.isArray(type)) {
    const concrete = type.find((item) => item !== 'null' && typeof item === 'string')
    return typeof concrete === 'string' ? concrete : undefined
  }
  return undefined
}

function checkLength(value: string | undefined, max: number, label: string): string | undefined {
  if (value === undefined) return undefined
  if (value.length > max) return `${label} is longer than ${max} characters`
  return undefined
}

function fail(message: string): { ok: false; message: string } {
  return { ok: false, message }
}

function ok(doc: DesignerDoc): EditResult {
  return { ok: true, doc }
}
