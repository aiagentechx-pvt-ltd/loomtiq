import {
  classifyDisplay,
  classifySchemaWidget,
  classifyRjsfWidget,
  collectFields,
  conditionalBranches,
  decimalSpecOf,
  fieldKind,
  placedPropertyNames,
  propertySchemaAt,
  isSiblingOrAncestor,
  joinPointer,
  pathToPointer,
  pointerToPath,
  readFlag,
  uiAt,
  uiLoomtiqFieldSchema,
  uiLoomtiqRootSchema,
  validateDefinition,
  xLoomtiqSchema,
  type ConditionalBranch,
  type DecimalSpec,
  type FieldKind,
  type UiLoomtiqField,
} from '@loomtiq/schema-core'
import { layoutKey, namesKey } from './layout-key.js'
import { isRecord, readOwn, scalarText } from './plain.js'
import type { VisibleWhen } from './values.js'

const INPUT_TYPES = new Set(['text', 'tel', 'url', 'email', 'search'])

export interface EnumOption {
  value: string
  label: string
  disabled: boolean
  raw: unknown
}

export interface LineColumnModel {
  field: string
  label: string
  width?: number
  display?: string
  issue?: string
  cell?: FieldModel
}

export interface ComputedModel {
  id: string
  label: string
  of: string[]
  display?: string
  scale?: number
  issue?: string
}

export interface TotalModel {
  column: string
  op: 'sum' | 'count' | 'min' | 'max'
  label: string
}

export interface FieldModel {
  pointer: string
  name: string
  schema: Record<string, unknown>
  required: boolean
  label: string
  help?: string
  description?: string
  placeholder?: string
  widget: string
  hostWidget: boolean
  widgetIssue?: string
  blocked?: string
  display: string
  hostDisplay: boolean
  displayIssue?: string
  readOnly: boolean
  schemaReadOnly: boolean
  disabled: boolean
  hidden: boolean
  span: 1 | 2 | 3
  visibleWhen?: VisibleWhen
  visibleIssue?: string
  options: EnumOption[]
  emptyValue?: unknown
  hasEmptyValue: boolean
  autofocus: boolean
  rows?: number
  inputType?: string
  autocomplete?: string
  hideError: boolean
  showLabel: boolean
  markdownWarning: boolean
  kind: FieldKind
  minItems?: number
  maxItems?: number
  fixedRows: boolean
  addable: boolean
  removable: boolean
  orderable: boolean
  optionIssues: string[]
  columns?: LineColumnModel[]
  computed?: ComputedModel[]
  totals?: TotalModel[]
  /** Present when the line field sets `ui:loomtiq.lines`. */
  lineIdentity?: { rowKey?: string; rowVersion?: string }
  itemFields?: FieldModel[]
  children?: FieldModel[]
  tagRules: { match: string | number | boolean; tone: string; label?: string }[]
  tagFallback: string
  currency?: string
  currencyPointer?: string
  /** Set when the schema declares the field as a money or decimal string. */
  decimal?: DecimalSpec
  dateStyle?: 'medium' | 'iso' | 'dmy'
  decimals?: number
  thresholds: { low: number; mid: number }
  lookup?: {
    source: string
    valueColumn: string
    labelColumn: string
    extraColumns: string[]
    pageSize: 10 | 25 | 50
    filter?: { column: string; fromPointer: string }
    allowFreeText: boolean
  }
  /** `if`/`then`/`else` arms that define this property. */
  branches: ConditionalBranch[]
  /** The property exists only inside a conditional arm, not in `properties`. */
  conditionalOnly: boolean
}

export interface NoteModel {
  after: string
  text: string
}

export interface SectionModel {
  id: string
  title: string
  description?: string
  columns: 1 | 2 | 3
  collapsible: boolean
  fields: FieldModel[]
  notes: NoteModel[]
}

export type FormModel =
  | { ok: false; messages: string[] }
  | {
      ok: true
      id?: string
      title?: string
      steps: boolean
      sections: SectionModel[]
      messages: string[]
      warnings: string[]
      fields: FieldModel[]
    }

export interface ModelInput {
  dataSchema: unknown
  uiSchema: unknown
  mode: 'edit' | 'submit'
  widgets: readonly string[]
  displays: readonly string[]
}

const cache = new Map<string, FormModel>()
const branchStack: ConditionalBranch[][] = []

function fieldBranches(pointer: string): ConditionalBranch[] {
  const all = branchStack[branchStack.length - 1] ?? []
  return all.filter((branch) => joinPointer(branch.parent, branch.name) === pointer)
}

export function getFormModel(input: ModelInput): FormModel {
  const key = layoutKey({
    dataSchema: input.dataSchema,
    uiSchema: input.uiSchema,
    mode: input.mode,
    widgetNames: namesKey(input.widgets),
    displayNames: namesKey(input.displays),
  })
  const hit = cache.get(key)
  if (hit) return hit
  const model = buildFormModel(input)
  if (cache.size >= 50) {
    const oldest = cache.keys().next().value
    if (oldest !== undefined) cache.delete(oldest)
  }
  cache.set(key, model)
  return model
}

export function clearFormModelCache(): void {
  cache.clear()
}

export function formModelCacheSize(): number {
  return cache.size
}

function buildFormModel(input: ModelInput): FormModel {
  const { dataSchema, uiSchema, mode } = input
  if (!isRecord(dataSchema)) return { ok: false, messages: ['Data Schema must be an object'] }
  const defined = validateDefinition({ dataSchema, uiSchema, widgets: input.widgets, displays: input.displays })
  const rootBlocked = defined.errors.some(
    (error) =>
      error.pointer === '' &&
      (error.code === 'INVALID_EXTENSION' || error.code === 'UNSUPPORTED_VERSION' || error.code === 'SCHEMA'),
  )
  if (defined.tier === 'C' || rootBlocked) {
    const messages = defined.errors.map((error) => error.message)
    return { ok: false, messages: messages.length > 0 ? messages : ['This form is not supported'] }
  }
  branchStack.push(conditionalBranches(dataSchema))
  try {
  const ui = isRecord(uiSchema) ? uiSchema : undefined
  let root: { id?: string; steps?: boolean; sections?: { id: string; title: string; description?: string; columns: 1 | 2 | 3; collapsible?: boolean; fields: string[]; notes?: { after: string; text: string }[] }[] } | undefined
  if (ui && ui['ui:loomtiq'] !== undefined) {
    const parsed = uiLoomtiqRootSchema.safeParse(ui['ui:loomtiq'])
    if (!parsed.success) return { ok: false, messages: [parsed.error.issues[0]?.message ?? 'ui:loomtiq is invalid'] }
    root = parsed.data
  }
  const widgets = new Set(input.widgets)
  const displays = new Set(input.displays)
  const byPointer = new Map(collectFields(dataSchema).map((field) => [field.pointer, field]))
  const seen = new Set<string>()
  const sections: SectionModel[] = []
  const listed = root?.sections
  if (listed && listed.length > 0) {
    for (const section of listed) {
      const fields: FieldModel[] = []
      for (const pointer of section.fields) {
        if (seen.has(pointer)) continue
        seen.add(pointer)
        const field = materialize(pointer, byPointer, uiSchema, ui, section.columns, widgets, displays, mode)
        if (field) fields.push(field)
      }
      sections.push({
        id: section.id,
        title: section.title,
        description: section.description,
        columns: section.columns,
        collapsible: section.collapsible === true,
        fields,
        notes: (section.notes ?? []).map((note) => ({ after: note.after, text: note.text })),
      })
    }
  } else {
    const names = orderNames(dataSchema, ui)
    const fields: FieldModel[] = []
    for (const name of names) {
      const field = materialize(pathToPointer([name]), byPointer, uiSchema, ui, 1, widgets, displays, mode)
      if (field) fields.push(field)
    }
    sections.push({
      id: 'form',
      title: typeof dataSchema.title === 'string' ? dataSchema.title : 'Form',
      columns: 1,
      collapsible: false,
      fields,
      notes: [],
    })
  }
  const fields = sections.flatMap((section) => section.fields)
  const messages = defined.errors.map((error) => error.message)
  if (mode === 'submit') {
    for (const field of collectFields(dataSchema)) {
      if (field.required && field.schema.readOnly === true && !Object.hasOwn(field.schema, 'default')) {
        const message = 'A required read-only field needs a default'
        if (!messages.includes(message)) messages.push(message)
      }
    }
  }
  return {
    ok: true,
    id: root?.id,
    title: typeof dataSchema.title === 'string' ? dataSchema.title : undefined,
    steps: root?.steps === true,
    sections,
    messages,
    warnings: defined.warnings.filter((warning) => warning.code !== 'ALT_WIDGET').map((warning) => warning.message),
    fields,
  }
  } finally {
    branchStack.pop()
  }
}

function materialize(
  pointer: string,
  byPointer: Map<string, { pointer: string; name: string; required: boolean; schema: Record<string, unknown> }>,
  uiSchema: unknown,
  rootUi: Record<string, unknown> | undefined,
  columns: 1 | 2 | 3,
  widgets: ReadonlySet<string>,
  displays: ReadonlySet<string>,
  mode: 'edit' | 'submit',
): FieldModel | undefined {
  const ref = byPointer.get(pointer)
  if (!ref) return undefined
  if (mode === 'submit' && ref.schema.readOnly === true && !Object.hasOwn(ref.schema, 'default')) return undefined
  return buildField(ref.pointer, ref.name, ref.schema, ref.required, uiSchema, rootUi, columns, widgets, displays, mode)
}

function buildField(
  pointer: string,
  name: string,
  schema: Record<string, unknown>,
  required: boolean,
  uiSchema: unknown,
  rootUi: Record<string, unknown> | undefined,
  columns: 1 | 2 | 3,
  widgets: ReadonlySet<string>,
  displays: ReadonlySet<string>,
  mode: 'edit' | 'submit',
): FieldModel {
  const ui = uiAt(uiSchema, pointer)
  const kind = fieldKind(schema)
  const lmtq = readLoomtiq(ui)
  const schemaReadOnly = schema.readOnly === true
  const readOnly = schemaReadOnly || flag(ui, rootUi, 'readonly') === true
  const widgetChoice = chooseWidget(schema, kind, ui, rootUi, lmtq.value, widgets)
  const displayChoice = chooseDisplay(schema, kind, lmtq.value, displays)
  const extension = readExtension(schema)
  const options = enumOptions(schema, ui, rootUi)
  const rows = flag(ui, rootUi, 'rows')
  const inputType = flag(ui, rootUi, 'inputType')
  const addable = boolOption(flag(ui, rootUi, 'addable'), true, 'addable')
  const removable = boolOption(flag(ui, rootUi, 'removable'), true, 'removable')
  const orderable = boolOption(flag(ui, rootUi, 'orderable'), true, 'orderable')
  const optionIssues = [addable.issue, removable.issue, orderable.issue].filter((issue): issue is string => Boolean(issue))
  const title = textFlag(flag(ui, rootUi, 'title'), 'Title')
  const label = title.text ?? (typeof schema.title === 'string' ? schema.title : name)
  if (title.issue) optionIssues.push(title.issue)
  const help = textFlag(flag(ui, rootUi, 'help'), 'Help')
  const descriptionFlag = textFlag(flag(ui, rootUi, 'description'), 'Description')
  const placeholder = textFlag(flag(ui, rootUi, 'placeholder'), 'Placeholder')
  if (help.issue) optionIssues.push(help.issue)
  if (placeholder.issue) optionIssues.push(placeholder.issue)
  const markdown =
    flag(ui, rootUi, 'enableMarkdownInDescription') === true || flag(ui, rootUi, 'enableMarkdownInHelp') === true
  const empty = flag(ui, rootUi, 'emptyValue')
  const labelFlag = flag(ui, rootUi, 'label')
  let showLabel = true
  if (labelFlag === false) showLabel = false
  else if (labelFlag !== undefined && labelFlag !== true) optionIssues.push('ui:label must be true or false')
  let rowsValue: number | undefined
  if (rows !== undefined) {
    if (typeof rows === 'number' && Number.isInteger(rows) && rows > 0 && rows <= 40) rowsValue = rows
    else optionIssues.push('Rows must be a whole number from 1 to 40')
  }
  let input: string | undefined
  let blocked = widgetChoice.blocked ?? lmtq.blocked ?? extension.blocked
  if (typeof inputType === 'string') {
    if (INPUT_TYPES.has(inputType)) input = inputType
    else blocked = blocked ?? `Input type "${inputType}" is not supported`
  }
  if (widgetChoice.widget === 'range') {
    if (typeof schema.minimum !== 'number' || typeof schema.maximum !== 'number') {
      blocked = blocked ?? 'Range needs a minimum and a maximum'
    }
  }
  const visible = lmtq.value?.visibleWhen as VisibleWhen | undefined
  let visibleIssue: string | undefined
  if (visible) {
    const atoms = 'all' in visible ? visible.all : 'any' in visible ? visible.any : [visible]
    if (atoms.some((atom) => !isSiblingOrAncestor(pointer, atom.pointer))) visibleIssue = 'Visibility rule is invalid'
    if (atoms.some((atom) => atom.op === 'in' && !Array.isArray(atom.value))) visibleIssue = 'Visibility rule is invalid'
  }
  const grid = lineGrid(pointer, schema, uiSchema, rootUi, lmtq.value, widgets, displays, mode)
  const children = kind === 'object' ? nestedFields(pointer, schema, uiSchema, rootUi, widgets, displays, mode) : undefined
  const itemFields =
    (kind === 'object-array' || kind === 'array') && !grid
      ? nestedFields(pointer, isRecord(schema.items) ? schema.items : {}, uiSchema, rootUi, widgets, displays, mode, true)
      : undefined
  return {
    pointer,
    name,
    schema,
    required,
    label,
    help: help.text,
    description: descriptionFlag.text ?? (typeof schema.description === 'string' ? schema.description : undefined),
    placeholder: placeholder.text,
    widget: widgetChoice.widget,
    hostWidget: widgetChoice.host,
    widgetIssue: widgetChoice.issue,
    blocked,
    display: displayChoice.display,
    hostDisplay: displayChoice.host,
    displayIssue: displayChoice.issue,
    readOnly,
    schemaReadOnly,
    disabled: flag(ui, rootUi, 'disabled') === true,
    hidden: flag(ui, rootUi, 'widget') === 'hidden' || widgetChoice.widget === 'hidden',
    span: clampSpan(lmtq.value?.span, columns),
    visibleWhen: visible,
    visibleIssue,
    options,
    emptyValue: empty,
    hasEmptyValue: empty !== undefined,
    autofocus: flag(ui, rootUi, 'autofocus') === true,
    rows: rowsValue,
    inputType: input,
    autocomplete: typeof flag(ui, rootUi, 'autocomplete') === 'string' ? String(flag(ui, rootUi, 'autocomplete')) : undefined,
    hideError: flag(ui, rootUi, 'hideError') === true,
    showLabel,
    markdownWarning: markdown,
    kind,
    minItems: typeof schema.minItems === 'number' ? schema.minItems : undefined,
    maxItems: typeof schema.maxItems === 'number' ? schema.maxItems : undefined,
    fixedRows: extension.fixedRows,
    addable: addable.value && !schemaReadOnly && !extension.fixedRows,
    removable: removable.value && !schemaReadOnly && !extension.fixedRows,
    orderable: orderable.value && !schemaReadOnly && !extension.fixedRows,
    optionIssues,
    columns: grid?.columns,
    computed: grid?.computed,
    totals: grid?.totals,
    lineIdentity: lmtq.value?.lines,
    itemFields,
    children,
    tagRules: lmtq.value?.tagRules ?? [],
    tagFallback: lmtq.value?.tagFallback ?? 'neutral',
    currency: lmtq.value?.currency ?? extension.currency,
    currencyPointer: extension.currencyPointer,
    decimal: decimalSpecOf(schema),
    dateStyle: lmtq.value?.dateStyle,
    decimals: lmtq.value?.decimals,
    thresholds: lmtq.value?.thresholds ?? { low: 0.7, mid: 0.85 },
    lookup: lookupModel(lmtq.value),
    ...branchState(pointer),
  }
}

function lookupModel(field: UiLoomtiqField | undefined): FieldModel['lookup'] {
  if (!field || field.widget !== 'dataset-lookup') return undefined
  if (!field.source || !field.valueColumn || !field.labelColumn) return undefined
  return {
    source: field.source,
    valueColumn: field.valueColumn,
    labelColumn: field.labelColumn,
    extraColumns: (field.extraColumns ?? []).slice(0, 4),
    pageSize: field.pageSize === 25 || field.pageSize === 50 ? field.pageSize : 10,
    filter: field.filter,
    allowFreeText: field.allowFreeText === true,
  }
}

function branchState(pointer: string): { branches: ConditionalBranch[]; conditionalOnly: boolean } {
  const branches = fieldBranches(pointer)
  return { branches, conditionalOnly: branches.length > 0 && branches.every((branch) => branch.added) }
}

function nestedFields(
  pointer: string,
  schema: Record<string, unknown>,
  uiSchema: unknown,
  rootUi: Record<string, unknown> | undefined,
  widgets: ReadonlySet<string>,
  displays: ReadonlySet<string>,
  mode: 'edit' | 'submit',
  items = false,
): FieldModel[] {
  const node = items ? uiAt(uiSchema, `${pointer}/*`) : uiAt(uiSchema, pointer)
  const names = orderNames(schema, node)
  const required = new Set(Array.isArray(schema.required) ? schema.required.filter((item) => typeof item === 'string') : [])
  const fields: FieldModel[] = []
  for (const name of names) {
    if (items && conditionalOnlyName(schema, name)) continue
    const child = propertySchemaAt(schema, name)
    if (!isRecord(child)) continue
    const childPointer = pathToPointer(items ? [...pointerToPath(pointer), '*', name] : [...pointerToPath(pointer), name])
    if (mode === 'submit' && child.readOnly === true && !Object.hasOwn(child, 'default')) continue
    fields.push(buildField(childPointer, name, child, required.has(name), uiSchema, rootUi, 1, widgets, displays, mode))
  }
  return fields
}

function lineGrid(
  pointer: string,
  schema: Record<string, unknown>,
  uiSchema: unknown,
  rootUi: Record<string, unknown> | undefined,
  lmtq: UiLoomtiqField | undefined,
  widgets: ReadonlySet<string>,
  displays: ReadonlySet<string>,
  mode: 'edit' | 'submit',
): { columns: LineColumnModel[]; computed?: ComputedModel[]; totals?: TotalModel[] } | undefined {
  const grid = lmtq?.grid
  if (!grid || !isRecord(schema.items)) return undefined
  const itemFields = nestedFields(pointer, schema.items, uiSchema, rootUi, widgets, displays, mode, true)
  const byName = new Map(itemFields.map((field) => [field.name, field]))
  const columns: LineColumnModel[] = []
  for (const column of grid.columns) {
    const cell = byName.get(column.field)
    const label = column.label ?? cell?.label ?? column.field
    if (!cell) {
      if (conditionalOnlyName(schema.items, column.field)) continue
      columns.push({ field: column.field, label, width: column.width, issue: `Unknown column "${column.field}"` })
      continue
    }
    let issue: string | undefined
    if (column.display) {
      const classified = classifyDisplay(column.display, cell.schema, displays)
      if (classified && !displays.has(column.display)) issue = classified.message
    }
    columns.push({ field: column.field, label, width: column.width, display: column.display, issue, cell })
  }
  const computed = grid.computed?.map((column) => {
    const scales = column.of.map((name) => scaleFrom(byName.get(name)?.schema))
    const known = scales.filter((scale): scale is number => scale !== undefined)
    const missing = column.of.filter((name) => !byName.has(name))
    return {
      id: column.id,
      label: column.label ?? column.id,
      of: column.of,
      display: column.display,
      scale: known.length > 0 ? Math.max(...known) : undefined,
      issue: missing.length > 0 ? `Unknown field "${missing[0]}"` : known.length === 0 && column.display === 'currency' ? 'Missing money scale' : undefined,
    }
  })
  const totals = grid.totals?.map((total) => ({
    column: total.column,
    op: total.op,
    label: total.label ?? total.column,
  }))
  return { columns, computed, totals }
}

/** Decimal places of a computed operand. A whole-number field has none. A plain number has no scale. */
function scaleFrom(schema: Record<string, unknown> | undefined): number | undefined {
  if (!schema) return undefined
  const decimal = decimalSpecOf(schema)
  if (decimal) return decimal.scale
  return schema.type === 'integer' ? 0 : undefined
}

function chooseWidget(
  schema: Record<string, unknown>,
  kind: FieldKind,
  ui: Record<string, unknown> | undefined,
  rootUi: Record<string, unknown> | undefined,
  lmtq: UiLoomtiqField | undefined,
  widgets: ReadonlySet<string>,
): { widget: string; host: boolean; issue?: string; blocked?: string } {
  const schemaWidget = lmtq?.widget
  const rjsfWidget = flag(ui, rootUi, 'widget')
  const requested = schemaWidget ?? (typeof rjsfWidget === 'string' ? rjsfWidget : undefined)
  if (!requested) return { widget: defaultWidget(schema, kind), host: false }
  if (widgets.has(requested)) return { widget: requested, host: true }
  if (schemaWidget) {
    const issue = classifySchemaWidget(schemaWidget, schema, widgets)
    if (!issue) return { widget: schemaWidget, host: false }
    if (issue.code === 'UNKNOWN_WIDGET') return { widget: defaultWidget(schema, kind), host: false, issue: issue.message }
    return { widget: '', host: false, blocked: issue.message }
  }
  const issue = classifyRjsfWidget(String(rjsfWidget), schema, widgets)
  if (!issue) return { widget: String(rjsfWidget), host: false }
  if (issue.code === 'UNKNOWN_WIDGET') {
    return { widget: defaultWidget(schema, kind), host: false, issue: issue.message }
  }
  return { widget: '', host: false, blocked: issue.message }
}

function chooseDisplay(
  schema: Record<string, unknown>,
  kind: FieldKind,
  lmtq: UiLoomtiqField | undefined,
  displays: ReadonlySet<string>,
): { display: string; host: boolean; issue?: string } {
  const requested = lmtq?.display
  if (!requested) return { display: defaultDisplay(kind, schema), host: false }
  if (displays.has(requested)) return { display: requested, host: true }
  const issue = classifyDisplay(requested, schema, displays)
  if (!issue) return { display: requested, host: false }
  if (issue.code === 'UNKNOWN_DISPLAY') return { display: defaultDisplay(kind, schema), host: false, issue: issue.message }
  return { display: '', host: false, issue: issue.message }
}

function defaultWidget(schema: Record<string, unknown>, kind: FieldKind): string {
  if (kind === 'boolean') return 'checkbox'
  if (kind === 'enum-array') return 'checkboxes'
  if (kind === 'object-array' || kind === 'array') return 'array'
  if (kind === 'object') return 'object'
  if (Array.isArray(schema.enum)) return 'select'
  if (kind === 'string' && schema.format === 'email') return 'email'
  if (kind === 'string' && (schema.format === 'uri' || schema.format === 'url')) return 'uri'
  if (kind === 'string' && schema.format === 'date') return 'date'
  if (kind === 'string' && schema.format === 'date-time') return 'datetime'
  if (kind === 'string' && schema.format === 'time') return 'time'
  return 'text'
}

function defaultDisplay(kind: FieldKind, schema: Record<string, unknown>): string {
  const decimal = decimalSpecOf(schema)
  if (decimal) return decimal.kind === 'money' ? 'currency' : 'number'
  if (kind === 'enum-array') return 'tags'
  if (kind === 'object-array' || kind === 'array') return 'count'
  return 'text'
}

function enumOptions(schema: Record<string, unknown>, ui: Record<string, unknown> | undefined, rootUi: Record<string, unknown> | undefined): EnumOption[] {
  const source = Array.isArray(schema.enum)
    ? schema.enum
    : isRecord(schema.items) && Array.isArray(schema.items.enum)
      ? schema.items.enum
      : undefined
  if (!source) return []
  const names = flag(ui, rootUi, 'enumNames')
  const disabledFlag = flag(ui, rootUi, 'enumDisabled')
  const disabled = new Set((Array.isArray(disabledFlag) ? disabledFlag : []).map((item) => scalarText(item)))
  const order = flag(ui, rootUi, 'enumOrder')
  let values = source
  if (Array.isArray(order)) {
    const listed = order.filter((item) => values.some((value) => Object.is(value, item) || scalarText(value) === scalarText(item)))
    const rest = values.filter((value) => !listed.some((item) => Object.is(item, value) || scalarText(item) === scalarText(value)))
    values = [...listed, ...rest]
  }
  return values.map((raw) => {
    const label = enumLabel(raw, source, names)
    return { value: scalarText(raw), label, disabled: disabled.has(scalarText(raw)), raw }
  })
}

function enumLabel(raw: unknown, values: unknown, names: unknown): string {
  const fallback = typeof raw === 'string' ? raw : scalarText(raw)
  if (Array.isArray(names) && Array.isArray(values)) {
    const index = values.findIndex((value) => Object.is(value, raw) || String(value) === String(raw))
    const named = index >= 0 ? names[index] : undefined
    if (typeof named === 'string') return named
  } else if (isRecord(names)) {
    const named = readOwn(names, String(raw))
    if (typeof named === 'string') return named
  }
  return fallback
}

function conditionalOnlyName(schema: Record<string, unknown>, name: string): boolean {
  const branches = conditionalBranches(schema).filter((branch) => branch.parent === '' && branch.name === name)
  return branches.length > 0 && branches.every((branch) => branch.added)
}

function orderNames(schema: Record<string, unknown>, ui: Record<string, unknown> | undefined): string[] {
  const properties = placedPropertyNames(schema)
  const order = ui?.['ui:order']
  if (!Array.isArray(order)) return properties
  const star = order.indexOf('*')
  const named = (items: unknown[]) => items.filter((item): item is string => typeof item === 'string' && item !== '*' && properties.includes(item))
  if (star < 0) return named(order)
  const before = named(order.slice(0, star))
  const after = named(order.slice(star + 1)).filter((name) => !before.includes(name))
  const rest = properties.filter((name) => !before.includes(name) && !after.includes(name))
  return [...before, ...rest, ...after]
}

function flag(ui: Record<string, unknown> | undefined, rootUi: Record<string, unknown> | undefined, name: string): unknown {
  if (ui) {
    const local = readFlag(ui, name)
    if (local !== undefined) return local
  }
  const global = rootUi && isRecord(rootUi['ui:globalOptions']) ? readOwn(rootUi['ui:globalOptions'], name) : undefined
  return global
}

function textFlag(value: unknown, label: string): { text?: string; issue?: string } {
  if (value === undefined) return {}
  if (typeof value === 'string') return { text: value }
  return { issue: `${label} must be text` }
}

function boolOption(value: unknown, fallback: boolean, label: string): { value: boolean; issue?: string } {
  if (value === undefined) return { value: fallback }
  if (typeof value === 'boolean') return { value }
  return { value: false, issue: `${label} must be true or false` }
}

function clampSpan(span: 1 | 2 | 3 | undefined, columns: 1 | 2 | 3): 1 | 2 | 3 {
  const value = span ?? 1
  if (value > columns) return columns
  return value
}

function readLoomtiq(ui: Record<string, unknown> | undefined): { value?: UiLoomtiqField; blocked?: string } {
  if (!ui || ui['ui:loomtiq'] === undefined) return {}
  const parsed = uiLoomtiqFieldSchema.safeParse(ui['ui:loomtiq'])
  if (!parsed.success) return { blocked: parsed.error.issues[0]?.message ?? 'ui:loomtiq is invalid' }
  return { value: parsed.data }
}

function readExtension(schema: Record<string, unknown>): { currency?: string; currencyPointer?: string; fixedRows: boolean; blocked?: string } {
  if (schema['x-loomtiq'] === undefined) return { fixedRows: false }
  const parsed = xLoomtiqSchema.safeParse(schema['x-loomtiq'])
  if (!parsed.success) return { fixedRows: false, blocked: parsed.error.issues[0]?.message ?? 'x-loomtiq is invalid' }
  return {
    currency: parsed.data.currency,
    currencyPointer: parsed.data.currencyPointer,
    fixedRows: parsed.data.fixedRows === true,
  }
}

export function flatFields(model: FormModel): FieldModel[] {
  if (!model.ok) return []
  return model.fields.filter((field) => !field.hidden)
}
