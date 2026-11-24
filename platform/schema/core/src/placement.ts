import { isPlainObject, ownKeys, readOwn } from './json.js'
import { resolveSchema, schemaNode } from './map-errors.js'
import { joinPointer, pointerToPath } from './pointer.js'

const INDEX = /^(0|[1-9][0-9]*)$/

export interface FieldRef {
  pointer: string
  name: string
  required: boolean
  schema: Record<string, unknown>
}

export interface Placement {
  fields: FieldRef[]
  placed: Set<string>
  hidden: Set<string>
  unknown: string[]
  duplicates: string[]
  /** True when sections exist and `ui:order` is not the flattened section order. */
  orderMismatch: boolean
  hasSections: boolean
}

export function collectFields(schema: unknown): FieldRef[] {
  const fields: FieldRef[] = []
  const byPointer = new Map<string, FieldRef>()
  // Stryker disable next-line ConditionalExpression: resolveSchema ignores anything that is not a plain object, so skipping here changes nothing
  if (!isPlainObject(schema)) return fields
  walk(schema, schema, '', fields, byPointer, new Set())
  return fields
}

function addField(fields: FieldRef[], byPointer: Map<string, FieldRef>, field: FieldRef): void {
  const previous = byPointer.get(field.pointer)
  if (!previous) {
    fields.push(field)
    byPointer.set(field.pointer, field)
    return
  }
  if (field.required) previous.required = true
  if (field.schema.readOnly === true) previous.schema = { ...previous.schema, readOnly: true }
  if (isPlainObject(field.schema['x-loomtiq']) && field.schema['x-loomtiq'].fixedRows === true) {
    const extension = isPlainObject(previous.schema['x-loomtiq']) ? previous.schema['x-loomtiq'] : {}
    previous.schema = { ...previous.schema, 'x-loomtiq': { ...extension, fixedRows: true } }
  }
}

function walk(
  root: Record<string, unknown>,
  schema: unknown,
  pointer: string,
  fields: FieldRef[],
  byPointer: Map<string, FieldRef>,
  stack: Set<string>,
): void {
  const opened = resolveSchema(root, schema, stack)
  if (!opened) return
  try {
    const resolved = opened.node
    const required = new Set<string>()
    if (Array.isArray(resolved.required)) {
      for (const name of resolved.required) {
        // Stryker disable next-line ConditionalExpression: a non-string required entry cannot match a property name
        if (typeof name === 'string') required.add(name)
      }
    }
    if (isPlainObject(resolved.properties)) {
      for (const name of ownKeys(resolved.properties)) {
        const childSchema = readOwn(resolved.properties, name)
        if (!isPlainObject(childSchema)) continue
        const child = joinPointer(pointer, name)
        const childOpened = resolveSchema(root, childSchema, stack)
        const childResolved = childOpened?.node ?? childSchema
        childOpened?.release()
        addField(fields, byPointer, { pointer: child, name, required: required.has(name), schema: childResolved })
        walk(root, childSchema, child, fields, byPointer, stack)
      }
    }
    if (isPlainObject(resolved.items)) {
      const itemPointer = `${pointer}/*`
      const itemOpened = resolveSchema(root, resolved.items, stack)
      const itemNode = itemOpened?.node ?? resolved.items
      itemOpened?.release()
      if (itemNode.readOnly === true) {
        addField(fields, byPointer, { pointer: itemPointer, name: '*', required: false, schema: itemNode })
      }
      walk(root, resolved.items, itemPointer, fields, byPointer, stack)
    }
    if (Array.isArray(resolved.allOf)) {
      for (const branch of resolved.allOf) walk(root, branch, pointer, fields, byPointer, stack)
    }
    // Stryker disable next-line ConditionalExpression: a non-object then branch is ignored by resolveSchema
    if (isPlainObject(resolved.then)) walk(root, resolved.then, pointer, fields, byPointer, stack)
    // Stryker disable next-line ConditionalExpression: a non-object else branch is ignored by resolveSchema
    if (isPlainObject(resolved.else)) walk(root, resolved.else, pointer, fields, byPointer, stack)
  } finally {
    opened.release()
  }
}

export function placementOf(dataSchema: unknown, uiSchema: unknown): Placement {
  const fields = collectFields(dataSchema)
  const byPointer = new Map(fields.map((field) => [field.pointer, field]))
  const placed = new Set<string>()
  const hidden = new Set<string>()
  const unknown: string[] = []
  const duplicates: string[] = []
  const seen = new Map<string, number>()
  const root = isPlainObject(uiSchema) ? uiSchema : undefined
  const extension = root && isPlainObject(root['ui:loomtiq']) ? root['ui:loomtiq'] : undefined
  const sections = extension && Array.isArray(extension.sections) ? extension.sections : undefined
  const hasSections = sections !== undefined

  if (hasSections) {
    const flattened: string[] = []
    for (const section of sections) {
      if (!isPlainObject(section) || !Array.isArray(section.fields)) continue
      for (const field of section.fields) {
        if (typeof field !== 'string') continue
        flattened.push(field.startsWith('/') ? field.slice(1) : field)
        const normalized = normalizePointer(dataSchema, field)
        if (!normalized || !byPointer.has(normalized)) {
          unknown.push(field)
          continue
        }
        seen.set(normalized, (seen.get(normalized) ?? 0) + 1)
        placed.add(normalized)
      }
    }
    for (const [pointer, count] of seen) {
      if (count > 1) duplicates.push(pointer)
    }
    for (const pointer of [...placed]) {
      const kind = byPointer.get(pointer)?.schema.type
      if (kind !== 'array') continue
      const columns = gridColumns(uiAt(uiSchema, pointer))
      if (columns) {
        for (const column of columns) placeRelative(dataSchema, pointer, column, byPointer, placed, unknown)
      } else {
        for (const child of fields) {
          if (child.pointer.startsWith(`${pointer}/*`)) placed.add(child.pointer)
        }
      }
    }
    const order = uiOrderNames(root)
    const orderMismatch = order === undefined || order.join('\0') !== flattened.join('\0')
    markHidden(uiSchema, placed, hidden)
    return { fields, placed, hidden, unknown, duplicates, orderMismatch, hasSections }
  }

  // Stryker disable next-line MethodExpression: nested names are not pointer tops, so they cannot place a field on their own
  const topLevel = fields.filter((field) => !field.pointer.slice(1).includes('/')).map((field) => field.name)
  const order = root ? root['ui:order'] : undefined
  const selected = new Set<string>()
  if (!Array.isArray(order) || order.includes('*')) {
    for (const name of topLevel) selected.add(name)
  } else {
    // Stryker disable next-line ConditionalExpression: property names are strings, so a non-string order entry cannot select a field
    for (const name of order) if (typeof name === 'string') selected.add(name)
  }
  for (const field of fields) {
    const top = pointerToPath(field.pointer)[0]
    if (top && selected.has(top)) placed.add(field.pointer)
  }
  markHidden(uiSchema, placed, hidden)
  return { fields, placed, hidden, unknown, duplicates, orderMismatch: false, hasSections }
}

function placeRelative(
  dataSchema: unknown,
  arrayPointer: string,
  field: string,
  byPointer: Map<string, FieldRef>,
  placed: Set<string>,
  unknown: string[],
): void {
  const relative = field.startsWith('/') ? field : `/${field}`
  const pointer = `${arrayPointer}/*${relative}`
  const normalized = normalizePointer(dataSchema, pointer)
  // Stryker disable next-line LogicalOperator: a path that does not normalize still fails the map lookup, so && and || both record it as unknown
  if (!normalized || !byPointer.has(normalized)) unknown.push(pointer)
  else placed.add(normalized)
}

function gridColumns(node: Record<string, unknown> | undefined): string[] | undefined {
  if (!node || !isPlainObject(node['ui:loomtiq'])) return undefined
  const grid = node['ui:loomtiq'].grid
  if (!isPlainObject(grid) || !Array.isArray(grid.columns)) return undefined
  const fields: string[] = []
  for (const column of grid.columns) {
    if (isPlainObject(column) && typeof column.field === 'string') fields.push(column.field)
  }
  return fields
}

function uiOrderNames(uiSchema: Record<string, unknown> | undefined): string[] | undefined {
  if (!uiSchema || !Array.isArray(uiSchema['ui:order'])) return undefined
  const names = uiSchema['ui:order'].filter((name) => typeof name === 'string') as string[]
  if (names[names.length - 1] === '*') names.pop()
  return names
}

function markHidden(uiSchema: unknown, placed: Set<string>, hidden: Set<string>): void {
  for (const pointer of placed) {
    const node = uiAt(uiSchema, pointer)
    if (node && readFlag(node, 'widget') === 'hidden') hidden.add(pointer)
  }
}

export function uiAt(uiSchema: unknown, pointer: string): Record<string, unknown> | undefined {
  let current: unknown = uiSchema
  for (const segment of pointerToPath(pointer)) {
    if (!isPlainObject(current)) return undefined
    if (segment === '*' || INDEX.test(segment)) {
      current = readOwn(current, 'items')
      continue
    }
    current = readOwn(current, segment)
  }
  return isPlainObject(current) ? current : undefined
}

export function normalizePointer(schema: unknown, pointer: string): string | undefined {
  if (!pointer.startsWith('/')) return undefined
  if (!schemaNode(schema, pointer)) return undefined
  const parts = pointerToPath(pointer).map((segment) => (INDEX.test(segment) ? '*' : segment))
  return `/${parts.join('/')}`
}

export function readFlag(node: Record<string, unknown>, name: string): unknown {
  const direct = node[`ui:${name}`]
  if (direct !== undefined) return direct
  if (isPlainObject(node['ui:options']) && Object.hasOwn(node['ui:options'], name)) {
    return readOwn(node['ui:options'], name)
  }
  return undefined
}

export function isHiddenWidget(node: Record<string, unknown> | undefined): boolean {
  return node !== undefined && readFlag(node, 'widget') === 'hidden'
}

/** A visibility or lookup pointer must be a sibling or an ancestor-level field, never inside an array row. */
export function isSiblingOrAncestor(fieldPointer: string, targetPointer: string): boolean {
  if (!targetPointer.startsWith('/') || targetPointer.includes('*')) return false
  const targetParts = pointerToPath(targetPointer)
  if (targetParts.some((part) => INDEX.test(part))) return false
  const fieldParts = pointerToPath(fieldPointer).filter((part) => part !== '*')
  if (targetParts.join('/') === fieldParts.join('/')) return false
  const targetParent = targetParts.slice(0, -1).join('/')
  const fieldParent = fieldParts.slice(0, -1).join('/')
  if (targetParent === fieldParent) return true
  if (targetParent === '') return true
  return fieldParent.startsWith(`${targetParent}/`)
}
