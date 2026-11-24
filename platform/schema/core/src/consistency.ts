import { conditionalBranches, repeatedPropertyNames } from './branches.js'
import { canonicalJson } from './canonical.js'
import { isPlainObject, ownKeys, readOwn } from './json.js'
import { LIMITS } from './limits.js'
import { resolveSchema, schemaNode } from './map-errors.js'
import { joinPointer, pointerToPath } from './pointer.js'
import {
  collectFields,
  isHiddenWidget,
  isSiblingOrAncestor,
  placementOf,
  readFlag,
  uiAt,
  type FieldRef,
} from './placement.js'
import { problem, type SchemaProblem } from './problem.js'
import { RJSF_UI_KEY_SET, RJSF_WIDGET_COMPONENT_SET, TIER_B_WIDGETS, TIER_C_WIDGETS } from './profile/rjsf-catalog.js'
import {
  gridLayoutSchema,
  parseExtension,
  uiLoomtiqFieldSchema,
  uiLoomtiqRootSchema,
  xLoomtiqRootSchema,
  xLoomtiqSchema,
  zodConfig,
} from './schema.js'
import type { ConsistencyOptions, Tier, TierFinding } from './types.js'
import { findUnsafeKeys } from './unsafe.js'
import { classifyDisplay, classifySchemaWidget, classifyRjsfWidget, fieldKind } from './widgets.js'
import { normalizePointer } from './placement.js'

export interface ConsistencyReport {
  errors: SchemaProblem[]
  warnings: SchemaProblem[]
  tier: Tier
  findings: TierFinding[]
}

export function checkConsistency(doc: unknown, options: ConsistencyOptions = {}): ConsistencyReport {
  if (zodConfig.jitless !== true) {
    return {
      errors: [problem('error', 'SCHEMA', '', 'Zod must not compile code')],
      warnings: [],
      tier: 'C',
      findings: [],
    }
  }
  const errors: SchemaProblem[] = []
  const warnings: SchemaProblem[] = []
  const findings: TierFinding[] = []
  if (!isPlainObject(doc) || !isPlainObject(doc.dataSchema)) {
    errors.push(problem('error', 'SCHEMA', '', 'Data Schema must be an object'))
    return { errors, warnings, tier: 'C', findings }
  }
  const dataSchema = doc.dataSchema
  const widgets = new Set<string>()
  if (options.widgets) for (const name of options.widgets) widgets.add(name)
  const displays = new Set<string>()
  if (options.displays) for (const name of options.displays) displays.add(name)
  const fields = new Set<string>()
  if (options.fields) for (const name of options.fields) fields.add(name)
  const virtuals = new Set<string>(['$select', '$actions'])
  if (options.virtualColumns) for (const name of options.virtualColumns) virtuals.add(name)

  walkExtensions(dataSchema, dataSchema, '', true, errors)
  warnImplicitAdditional(dataSchema, '', warnings)
  // Stryker disable next-line ConditionalExpression: an omitted document has no keys
  if (doc.uiSchema !== undefined) rejectUnsafeKeys(doc.uiSchema, errors)
  // Stryker disable next-line ConditionalExpression: an omitted document has no keys
  if (doc.gridLayout !== undefined) rejectUnsafeKeys(doc.gridLayout, errors)
  // Stryker disable next-line ConditionalExpression: an omitted document has no keys
  if (doc.gridLayouts !== undefined) rejectUnsafeKeys(doc.gridLayouts, errors)

  if (doc.uiSchema !== undefined) {
    if (!isPlainObject(doc.uiSchema)) {
      errors.push(problem('error', 'SCHEMA', '', 'UI Schema must be an object'))
    } else {
      checkForm(dataSchema, doc.uiSchema, { widgets, displays, fields, designer: options.designer === true }, errors, warnings, findings)
    }
  }
  if (doc.gridLayout !== undefined) checkGrid(dataSchema, doc.gridLayout, '', displays, virtuals, errors, warnings)
  if (isPlainObject(doc.gridLayouts)) {
    for (const name of ownKeys(doc.gridLayouts)) {
      checkGrid(dataSchema, readOwn(doc.gridLayouts, name), name, displays, virtuals, errors, warnings)
    }
  }

  walkSchemaLimits(dataSchema, dataSchema, '', warnings, findings, new Set())

  const tier: Tier = findings.some((finding) => finding.tier === 'C') ? 'C' : findings.length > 0 ? 'B' : 'A'
  return { errors, warnings, tier, findings }
}

function checkForm(
  dataSchema: Record<string, unknown>,
  uiSchema: Record<string, unknown>,
  registry: { widgets: Set<string>; displays: Set<string>; fields: Set<string>; designer: boolean },
  errors: SchemaProblem[],
  warnings: SchemaProblem[],
  findings: TierFinding[],
): void {
  const rootExtension = uiSchema['ui:loomtiq']
  let sectionsOk = true
  if (rootExtension !== undefined) {
    const parsed = parseExtension(uiLoomtiqRootSchema, rootExtension, 'ui:loomtiq', 'required')
    if (!parsed.ok) {
      sectionsOk = false
      errors.push(problem('error', parsed.code, '', parsed.message))
    } else if (parsed.value.sections) {
      const ids = new Set<string>()
      parsed.value.sections.forEach((section, index) => {
        if (ids.has(section.id)) {
          errors.push(
            problem('error', 'DUPLICATE_ID', `#/ui:loomtiq/sections/${index}`, `Section id "${section.id}" is used more than once`),
          )
        }
        ids.add(section.id)
        for (const note of section.notes ?? []) {
          if (!schemaNode(dataSchema, note.after)) {
            errors.push(problem('error', 'UNKNOWN_FIELD', note.after, 'This note does not follow a field in the Data Schema'))
          }
        }
      })
    }
  }
  walkUi(uiSchema, '', findings, warnings)
  const rootField = uiSchema['ui:field']
  if (typeof rootField === 'string' && !registry.fields.has(rootField)) {
    findings.push({ tier: 'B', pointer: '', keyword: 'ui:field', message: `Field "${rootField}" is custom` })
    pushName(
      { code: 'UNKNOWN_UI_FIELD', message: `Field "${rootField}" is not available` },
      '',
      registry.designer,
      errors,
      warnings,
    )
  }
  const placement = sectionsOk ? placementOf(dataSchema, uiSchema) : undefined
  if (placement) {
    for (const pointer of placement.unknown) {
      errors.push(problem('error', 'UNKNOWN_FIELD', pointer, 'This field is not in the Data Schema'))
    }
    for (const pointer of placement.duplicates) {
      errors.push(problem('error', 'DUPLICATE_FIELD', pointer, 'This field is placed more than once'))
    }
    if (placement.orderMismatch) {
      warnings.push(problem('warning', 'ORDER_MISMATCH', '', 'ui:order does not match the section order'))
    }
    const fieldPointers = new Set(placement.fields.map((field) => field.pointer))
    for (const field of placement.fields) {
      if (placement.placed.has(field.pointer) || isHiddenWidget(uiAt(uiSchema, field.pointer))) continue
      if (hasUnplacedAncestor(field.pointer, placement.placed, fieldPointers)) continue
      const code = field.required ? 'UNPLACED_REQUIRED' : 'UNPLACED_FIELD'
      const message = field.required ? 'A required field is not on the form' : 'A field is not on the form'
      warnings.push(problem('warning', code, field.pointer, message))
    }
  }

  const purpose = isPlainObject(uiSchema) && isPlainObject(uiSchema['ui:loomtiq']) ? uiSchema['ui:loomtiq'].purpose : undefined
  for (const field of collectFields(dataSchema)) {
    if (purpose === 'submit' && field.required && field.schema.readOnly === true && !Object.hasOwn(field.schema, 'default')) {
      errors.push(problem('error', 'READONLY_REQUIRED', field.pointer, 'A required read-only field needs a default'))
    }
    checkTextLimits(field, uiAt(uiSchema, field.pointer), errors)
    checkFieldUi(dataSchema, field, uiAt(uiSchema, field.pointer), registry, errors, warnings, findings)
  }
}

const LINE_CONDITIONAL = 'Conditional fields inside a line are not shown'

function walkSchemaLimits(
  root: Record<string, unknown>,
  schema: unknown,
  pointer: string,
  warnings: SchemaProblem[],
  findings: TierFinding[],
  seen: Set<object>,
): void {
  if (!isPlainObject(schema) || seen.has(schema)) return
  // Stryker disable next-line CallExpression: a second visit is a cycle, and walkExtensions overflows before this walk returns
  seen.add(schema)
  if (lineHidesConditionalFields(root, schema)) {
    warnings.push(problem('warning', 'LINE_CONDITIONAL', pointer, LINE_CONDITIONAL))
  }
  for (const name of repeatedPropertyNames(schema)) {
    const at = joinPointer(pointer, name)
    warnings.push(
      problem('warning', 'DUPLICATE_PROPERTY', at, `Property "${name}" is defined more than once. Only the first definition is shown`),
    )
    findings.push({ tier: 'B', pointer: at, keyword: 'allOf', message: `Property "${name}" is defined more than once` })
  }
  if (isPlainObject(schema.properties)) {
    for (const name of ownKeys(schema.properties)) {
      walkSchemaLimits(root, readOwn(schema.properties, name), joinPointer(pointer, name), warnings, findings, seen)
    }
  }
  walkSchemaLimits(root, schema.items, `${pointer}/*`, warnings, findings, seen)
  if (Array.isArray(schema.allOf)) {
    schema.allOf.forEach((branch, index) => walkSchemaLimits(root, branch, `${pointer}/allOf/${index}`, warnings, findings, seen))
  }
  for (const key of ['then', 'else'] as const) {
    walkSchemaLimits(root, schema[key], `${pointer}/${key}`, warnings, findings, seen)
  }
  if (isPlainObject(schema.definitions)) {
    for (const name of ownKeys(schema.definitions)) {
      walkSchemaLimits(root, readOwn(schema.definitions, name), `/definitions/${name}`, warnings, findings, seen)
    }
  }
}

function lineHidesConditionalFields(root: Record<string, unknown>, schema: Record<string, unknown>): boolean {
  const kind = fieldKind(schema)
  if (kind !== 'object-array' && kind !== 'array') return false
  const opened = resolveSchema(root, schema.items, new Set())
  if (!opened) return false
  return conditionalBranches(opened.node).some((branch) => branch.parent === '' && branch.added)
}

function hasUnplacedAncestor(pointer: string, placed: Set<string>, fields: Set<string>): boolean {
  const parts = pointer.split('/').slice(1, -1)
  let current = ''
  for (const part of parts) {
    current += `/${part}`
    if (fields.has(current) && !placed.has(current)) return true
  }
  return false
}

function checkTextLimits(
  field: FieldRef,
  node: Record<string, unknown> | undefined,
  errors: SchemaProblem[],
): void {
  const title = node && typeof node['ui:title'] === 'string' ? node['ui:title'] : field.schema.title
  if (typeof title === 'string' && title.length > LIMITS.maxLabelLength) {
    errors.push(problem('error', 'LIMIT', field.pointer, `Label is longer than ${LIMITS.maxLabelLength} characters`))
  }
  const help = node ? readFlag(node, 'help') : undefined
  if (typeof help === 'string' && help.length > LIMITS.maxHelpLength) {
    errors.push(problem('error', 'LIMIT', field.pointer, `Help is longer than ${LIMITS.maxHelpLength} characters`))
  }
  const placeholder = node ? readFlag(node, 'placeholder') : undefined
  if (typeof placeholder === 'string' && placeholder.length > LIMITS.maxPlaceholderLength) {
    errors.push(problem('error', 'LIMIT', field.pointer, `Placeholder is longer than ${LIMITS.maxPlaceholderLength} characters`))
  }
}

function checkFieldUi(
  dataSchema: Record<string, unknown>,
  field: FieldRef,
  node: Record<string, unknown> | undefined,
  registry: { widgets: Set<string>; displays: Set<string>; fields: Set<string>; designer: boolean },
  errors: SchemaProblem[],
  warnings: SchemaProblem[],
  findings: TierFinding[],
): void {
  if (!node) return
  const widget = typeof readFlag(node, 'widget') === 'string' ? String(readFlag(node, 'widget')) : undefined
  // Stryker disable next-line StringLiteral: an unknown fallback name is in no tier set, so it adds no finding
  noteWidget(widget ?? '', field.pointer, findings)
  if (widget === 'alt-date' || widget === 'alt-datetime') {
    warnings.push(problem('warning', 'ALT_WIDGET', field.pointer, `Widget "${widget}" is shown as a date input`))
  }
  if (widget) {
    const issue = classifyRjsfWidget(widget, field.schema, registry.widgets)
    if (issue) pushName(issue, field.pointer, registry.designer, errors, warnings)
  }
  const uiField = typeof node['ui:field'] === 'string' ? node['ui:field'] : undefined
  if (uiField && !registry.fields.has(uiField)) {
    findings.push({ tier: 'B', pointer: field.pointer, keyword: 'ui:field', message: `Field "${uiField}" is custom` })
    pushName(
      { code: 'UNKNOWN_UI_FIELD', message: `Field "${uiField}" is not available` },
      field.pointer,
      registry.designer,
      errors,
      warnings,
    )
  }
  if (readFlag(node, 'readonly') === true && field.schema.readOnly !== true) {
    warnings.push(problem('warning', 'READONLY_NOT_ENFORCED', field.pointer, 'Read-only here is not enforced by the Data Schema'))
  }
  if (readFlag(node, 'disabled') === true && field.schema.readOnly !== true) {
    warnings.push(problem('warning', 'READONLY_NOT_ENFORCED', field.pointer, 'Disabled here is not enforced by the Data Schema'))
  }

  const extension = node['ui:loomtiq']
  if (extension === undefined) return
  const parsed = parseExtension(uiLoomtiqFieldSchema, extension, 'ui:loomtiq', nestedVersion)
  if (!parsed.ok) {
    errors.push(problem('error', parsed.code, field.pointer, parsed.message))
    return
  }
  const lmtq = parsed.value
  if (lmtq.widget) {
    const issue = classifySchemaWidget(lmtq.widget, field.schema, registry.widgets)
    if (issue) pushName(issue, field.pointer, registry.designer, errors, warnings)
  }
  if (lmtq.display) {
    const issue = classifyDisplay(lmtq.display, field.schema, registry.displays)
    if (issue) pushName(issue, field.pointer, registry.designer, errors, warnings)
  }
  if (lmtq.visibleWhen && field.required) {
    errors.push(problem('error', 'CONDITIONAL_REQUIRED', field.pointer, 'A conditionally visible field cannot be unconditionally required'))
  }
  if (lmtq.visibleWhen) {
    const targets = 'pointer' in lmtq.visibleWhen
      ? [lmtq.visibleWhen.pointer]
      : 'all' in lmtq.visibleWhen
        ? lmtq.visibleWhen.all.map((item) => item.pointer)
        : lmtq.visibleWhen.any.map((item) => item.pointer)
    for (const target of targets) checkScopePointer(dataSchema, field.pointer, target, errors)
  }
  if (lmtq.filter) checkScopePointer(dataSchema, field.pointer, lmtq.filter.fromPointer, errors)
  if (lmtq.tagRules) warnTagRules(field.schema, lmtq.tagRules, field.pointer, warnings)
  if (lmtq.grid) {
    for (const column of lmtq.grid.columns) {
      const pointer = `${field.pointer}/*/${column.field}`
      const child = schemaNode(dataSchema, pointer)
      if (!child) continue
      if (column.display) {
        const issue = classifyDisplay(column.display, child, registry.displays)
        if (issue) pushName(issue, pointer, registry.designer, errors, warnings)
      }
    }
  }
  if (lmtq.lines) {
    for (const key of ['rowKey', 'rowVersion'] as const) {
      const rowPointer = lmtq.lines[key]
      if (!rowPointer) continue
      const target = lineItemPointer(field.pointer, rowPointer)
      if (!schemaNode(dataSchema, target)) {
        errors.push(problem('error', 'UNKNOWN_FIELD', target, `Line ${key} is not in the Data Schema`))
      }
    }
  }
  const dataLookup = lookupOf(field.schema)
  const uiLookup = uiLookupOf(lmtq)
  if (canonicalJson(dataLookup ?? null) !== canonicalJson(uiLookup ?? null)) {
    errors.push(problem('error', 'LOOKUP_MISMATCH', field.pointer, 'Lookup settings differ between the Data Schema and the UI Schema'))
  }
}

function lineItemPointer(arrayPointer: string, rowPointer: string): string {
  let pointer = joinPointer(arrayPointer, '*')
  for (const segment of pointerToPath(rowPointer)) pointer = joinPointer(pointer, segment)
  return pointer
}

function checkScopePointer(
  dataSchema: Record<string, unknown>,
  fieldPointer: string,
  target: string,
  errors: SchemaProblem[],
): void {
  if (!schemaNode(dataSchema, target)) {
    errors.push(problem('error', 'UNKNOWN_FIELD', target, 'This pointer is not in the Data Schema'))
    return
  }
  if (!isSiblingOrAncestor(fieldPointer, target)) {
    errors.push(problem('error', 'POINTER_SCOPE', target, 'This pointer must be a sibling or ancestor-level field'))
  }
}

function noteWidget(widget: string, pointer: string, findings: TierFinding[]): void {
  if (TIER_C_WIDGETS.has(widget)) {
    findings.push({ tier: 'C', pointer, keyword: 'ui:widget', message: `Widget "${widget}" is not supported` })
  } else if (TIER_B_WIDGETS.has(widget) || RJSF_WIDGET_COMPONENT_SET.has(widget)) {
    findings.push({ tier: 'B', pointer, keyword: 'ui:widget', message: `Widget "${widget}" is read-only in the designer` })
  }
}

function pushName(
  issue: { code: string; message: string },
  pointer: string,
  designer: boolean,
  errors: SchemaProblem[],
  warnings: SchemaProblem[],
): void {
  const blocksRendering = issue.code === 'UNSUPPORTED_KEYWORD' || issue.code === 'INCOMPATIBLE_WIDGET' || issue.code === 'INCOMPATIBLE_DISPLAY'
  if (blocksRendering || designer) {
    errors.push(problem('error', issue.code, pointer, issue.message))
    return
  }
  warnings.push(problem('warning', issue.code, pointer, issue.message))
}

function warnTagRules(
  schema: Record<string, unknown>,
  rules: readonly { match: string | number | boolean }[],
  pointer: string,
  warnings: SchemaProblem[],
): void {
  if (!Array.isArray(schema.enum)) return
  for (const rule of rules) {
    const matched = schema.enum.some((value) => sameMatch(value, rule.match))
    if (!matched) {
      warnings.push(problem('warning', 'TAG_RULE_NO_MATCH', pointer, 'A colour rule matches no allowed value'))
    }
  }
}

function sameMatch(left: unknown, right: unknown): boolean {
  if (typeof left === 'string' && typeof right === 'string') return left.toLowerCase() === right.toLowerCase()
  return Object.is(left, right)
}

interface LookupView {
  source: string | null
  valueColumn: string | null
  filter: { column: string; fromPointer: string } | null
  allowFreeText: boolean | null
}

function lookupOf(schema: Record<string, unknown>): LookupView | undefined {
  if (!isPlainObject(schema['x-loomtiq']) || !isPlainObject(schema['x-loomtiq'].lookup)) return undefined
  const lookup = schema['x-loomtiq'].lookup
  return {
    source: typeof lookup.source === 'string' ? lookup.source : null,
    valueColumn: typeof lookup.valueColumn === 'string' ? lookup.valueColumn : null,
    filter: isPlainObject(lookup.filter)
      ? {
          column: String(lookup.filter.column),
          fromPointer: String(lookup.filter.fromPointer),
        }
      : null,
    allowFreeText: typeof lookup.allowFreeText === 'boolean' ? lookup.allowFreeText : null,
  }
}

function uiLookupOf(field: {
  widget?: string
  source?: string
  valueColumn?: string
  filter?: { column: string; fromPointer: string }
  allowFreeText?: boolean
}): LookupView | undefined {
  const present = field.source !== undefined || field.valueColumn !== undefined || field.filter !== undefined || field.allowFreeText !== undefined
  if (!present) return undefined
  return {
    source: field.source ?? null,
    valueColumn: field.valueColumn ?? null,
    filter: field.filter ?? null,
    allowFreeText: field.allowFreeText ?? null,
  }
}

function walkUi(
  uiSchema: unknown,
  pointer: string,
  findings: TierFinding[],
  warnings: SchemaProblem[],
): void {
  if (!isPlainObject(uiSchema)) return
  for (const key of ownKeys(uiSchema)) {
    if (key.startsWith('ui:') && key !== 'ui:loomtiq' && !RJSF_UI_KEY_SET.has(key)) {
      warnings.push(problem('warning', 'UNKNOWN_UI_KEY', pointer, `Unknown UI key "${key}" is kept`))
    }
    if (key === 'ui:enableMarkdownInDescription' || key === 'ui:enableMarkdownInHelp') {
      warnings.push(problem('warning', 'MARKDOWN_IGNORED', pointer, 'Markdown is shown as plain text'))
    }
    if (key.endsWith('Template') && key.startsWith('ui:')) {
      findings.push({ tier: 'B', pointer, keyword: key, message: 'Custom templates are kept and shown as plain fields' })
    }
    if (key === 'ui:layoutGrid') {
      findings.push({ tier: 'B', pointer, keyword: key, message: 'ui:layoutGrid is ignored' })
    }
    if (key === 'ui:options' && isPlainObject(uiSchema[key])) {
      const options = uiSchema[key]
      if (options.enableMarkdownInDescription === true || options.enableMarkdownInHelp === true) {
        warnings.push(problem('warning', 'MARKDOWN_IGNORED', pointer, 'Markdown is shown as plain text'))
      }
      continue
    }
    if (key.startsWith('ui:')) continue
    const child = key === 'items' ? `${pointer}/*` : `${pointer}/${key}`
    walkUi(readOwn(uiSchema, key), child, findings, warnings)
  }
}

function rejectUnsafeKeys(value: unknown, errors: SchemaProblem[]): void {
  for (const hit of findUnsafeKeys(value)) {
    errors.push(problem('error', 'UNSAFE_KEY', hit.pointer, `Field name "${hit.key}" is not allowed`))
  }
}

function walkExtensions(
  root: Record<string, unknown>,
  schema: unknown,
  pointer: string,
  isRoot: boolean,
  errors: SchemaProblem[],
): void {
  if (schema === null || typeof schema !== 'object') return
  const node = schema as Record<string, unknown>
  if (node['x-loomtiq'] !== undefined) {
    const parsed = parseExtension(isRoot ? xLoomtiqRootSchema : xLoomtiqSchema, node['x-loomtiq'], 'x-loomtiq', isRoot ? 'required' : nestedVersion)
    if (!parsed.ok) errors.push(problem('error', parsed.code, pointer, parsed.message))
    else {
      if (parsed.value.currencyPointer && !schemaNode(root, parsed.value.currencyPointer)) {
        errors.push(problem('error', 'UNKNOWN_FIELD', parsed.value.currencyPointer, 'This pointer is not in the Data Schema'))
      }
      const fromPointer = parsed.value.lookup?.filter?.fromPointer
      if (fromPointer) checkScopePointer(root, pointer, fromPointer, errors)
    }
  }
  if (isPlainObject(node.properties)) {
    for (const name of ownKeys(node.properties)) {
      walkExtensions(root, readOwn(node.properties, name), `${pointer}/${name}`, false, errors)
    }
  }
  walkExtensions(root, node.items, `${pointer}/*`, false, errors)
  for (const key of ['if', 'then', 'else'] as const) {
    walkExtensions(root, node[key], `${pointer}/${key}`, false, errors)
  }
  if (Array.isArray(node.allOf)) {
    node.allOf.forEach((item, index) => walkExtensions(root, item, `${pointer}/allOf/${index}`, false, errors))
  }
  if (isPlainObject(node.definitions)) {
    for (const name of ownKeys(node.definitions)) {
      walkExtensions(root, readOwn(node.definitions, name), `/definitions/${name}`, false, errors)
    }
  }
}

// Stryker disable next-line StringLiteral: any mode other than required rejects a nested version the same way
const nestedVersion = 'forbidden'

function warnImplicitAdditional(schema: unknown, pointer: string, warnings: SchemaProblem[]): void {
  if (schema === null || typeof schema !== 'object') return
  const node = schema as Record<string, unknown>
  const type = node.type
  const objectType = type === 'object' || (Array.isArray(type) && type.includes('object'))
  if (objectType && node.additionalProperties !== false) {
    warnings.push(problem('warning', 'IMPLICIT_ADDITIONAL_PROPERTIES', pointer, 'This object does not set additionalProperties to false'))
  }
  if (isPlainObject(node.properties)) {
    for (const name of ownKeys(node.properties)) {
      warnImplicitAdditional(readOwn(node.properties, name), `${pointer}/${name}`, warnings)
    }
  }
  warnImplicitAdditional(node.items, `${pointer}/*`, warnings)
}

function checkGrid(
  dataSchema: Record<string, unknown>,
  layout: unknown,
  name: string,
  displays: Set<string>,
  virtuals: Set<string>,
  errors: SchemaProblem[],
  warnings: SchemaProblem[],
): void {
  const where = name ? `/${name}` : ''
  if (!isPlainObject(layout)) {
    errors.push(problem('error', 'INVALID_EXTENSION', where, 'Grid Layout must be an object'))
    return
  }
  if (layout.schemaVersion !== 1) {
    errors.push(problem('error', 'UNSUPPORTED_VERSION', where, `Grid Layout version ${String(layout.schemaVersion)} is not supported (this package supports version 1)`))
    return
  }
  const parsed = gridLayoutSchema.safeParse(layout)
  if (!parsed.success) {
    errors.push(problem('error', 'INVALID_EXTENSION', where, parsed.error.issues.slice(0, 1).map((issue) => issue.message).join('')))
    return
  }
  const ids = new Set<string>()
  const pointers = new Set<string>()
  parsed.data.columns.forEach((column, index) => {
    if (ids.has(column.id)) {
      errors.push(problem('error', 'DUPLICATE_ID', `#/columns/${index}/id`, `Column id "${column.id}" is used more than once`))
    }
    ids.add(column.id)
    pointers.add(column.pointer)
  })
  if (parsed.data.rowKey && !schemaNode(dataSchema, parsed.data.rowKey)) {
    errors.push(problem('error', 'UNKNOWN_FIELD', parsed.data.rowKey, 'This pointer is not in the Data Schema'))
  }
  for (const sort of parsed.data.defaultSort ?? []) {
    if (!pointers.has(sort.pointer)) {
      errors.push(problem('error', 'UNKNOWN_FIELD', sort.pointer, 'Sort does not use a column in this layout'))
    }
  }
  const card = parsed.data.card
  if (card) {
    const slots: { slot: string; id: string | undefined }[] = [
      { slot: 'title', id: card.title },
      { slot: 'subtitle', id: card.subtitle },
    ]
    card.fields.forEach((id, index) => slots.push({ slot: `fields/${index}`, id }))
    for (const { slot, id } of slots) {
      if (id && !ids.has(id)) {
        errors.push(problem('error', 'UNKNOWN_FIELD', `#/card/${slot}`, `Card field "${id}" is not a column id`))
      }
    }
  }
  for (const column of parsed.data.columns) {
    const pointer = column.pointer
    if (pointer.startsWith('$')) {
      if (!virtuals.has(pointer)) {
        errors.push(problem('error', 'UNKNOWN_FIELD', pointer, 'This virtual column is not registered'))
      }
      continue
    }
    const node = schemaNode(dataSchema, pointer)
    if (!node) {
      errors.push(problem('error', 'UNKNOWN_FIELD', pointer, 'This column is not in the Data Schema'))
      continue
    }
    if (column.display) {
      const issue = classifyDisplay(column.display, node, displays)
      if (issue) errors.push(problem('error', issue.code, pointer, issue.message))
    }
    if (column.tagRules && Array.isArray(node.enum)) warnTagRules(node, column.tagRules, pointer, warnings)
  }
}

export function shownSet(dataSchema: unknown, uiSchema: unknown): Set<string> {
  const placement = placementOf(dataSchema, uiSchema)
  const shown = new Set<string>()
  for (const pointer of placement.placed) {
    if (!placement.hidden.has(pointer)) shown.add(pointer)
  }
  return shown
}

export { normalizePointer, fieldKind }
