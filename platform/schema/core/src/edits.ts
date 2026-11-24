import { shownSet } from './consistency.js'
import { deepEqual } from './equal.js'
import { isPlainObject, ownKeys, readOwn } from './json.js'
import { LIMITS, UNSAFE_KEYS } from './limits.js'
import { resolveSchema } from './map-errors.js'
import { collectFields } from './placement.js'
import { getByPointer, joinPointer } from './pointer.js'
import { errorOf, type SchemaError } from './problem.js'
import type { CheckEditsInput } from './types.js'
import { nestedTooDeep } from './guards.js'
import { findUnsafeKeys } from './unsafe.js'

const UNSAFE = new Set<string>(UNSAFE_KEYS)

export function checkEdits(input: CheckEditsInput): SchemaError[] {
  const errors: SchemaError[] = []
  if (nestedTooDeep(input.after)) {
    return [errorOf('', 'limit', 'Record is nested too deeply', { limit: LIMITS.maxRecordDepth })]
  }
  for (const hit of findUnsafeKeys(input.after)) {
    errors.push(errorOf(hit.pointer, 'unsafeKey', 'This field name is not allowed', { key: hit.key }))
  }
  if (!isPlainObject(input.dataSchema)) {
    errors.push(errorOf('', 'schema', 'Data Schema must be an object', {}))
    return errors
  }
  const dataSchema = input.dataSchema
  const creating = input.before === undefined
  const fields = collectFields(dataSchema)
  const readOnly = new Set(fields.filter((field) => field.schema.readOnly === true).map((field) => field.pointer))
  const fixedRows = new Set(
    fields
      .filter((field) => isPlainObject(field.schema['x-loomtiq']) && field.schema['x-loomtiq'].fixedRows === true)
      .map((field) => field.pointer),
  )
  const shown = shownSet(dataSchema, input.uiSchema)
  const fieldPointers = new Set(fields.map((field) => field.pointer))

  for (const field of fields) {
    if (!readOnly.has(field.pointer) || hasAncestor(field.pointer, readOnly)) continue
    for (const pointer of concretePointers(field.pointer, input.before, input.after)) {
      const after = getByPointer(input.after, pointer)
      if (creating) {
        if (!after.found) continue
        if (Object.hasOwn(field.schema, 'default') && deepEqual(after.value, field.schema.default)) continue
        errors.push(errorOf(pointer, 'readOnly', "This field can't be changed", {}))
        continue
      }
      const before = getByPointer(input.before, pointer)
      if (before.found !== after.found || (before.found && !deepEqual(before.value, after.value))) {
        errors.push(errorOf(pointer, 'readOnly', "This field can't be changed", {}))
      }
    }
  }

  for (const field of fields) {
    if (shown.has(field.pointer) || hasUnshownAncestor(field.pointer, shown, fieldPointers)) continue
    for (const pointer of concretePointers(field.pointer, input.before, input.after)) {
      const after = getByPointer(input.after, pointer)
      if (creating) {
        if (after.found) errors.push(errorOf(pointer, 'notEditable', "This field can't be submitted", {}))
        continue
      }
      const before = getByPointer(input.before, pointer)
      if (before.found !== after.found || (before.found && !deepEqual(before.value, after.value))) {
        errors.push(errorOf(pointer, 'notEditable', "This field can't be changed", {}))
      }
    }
  }

  flagUndeclared(dataSchema, dataSchema, input.after, '', input.before, creating, errors, new Set())

  if (!creating) {
    for (const pointer of fixedRows) {
      if (readOnly.has(pointer)) continue
      const before = getByPointer(input.before, pointer)
      const after = getByPointer(input.after, pointer)
      const left = Array.isArray(before.value) ? before.value.length : before.found ? -1 : 0
      const right = Array.isArray(after.value) ? after.value.length : after.found ? -1 : 0
      if (left !== right) {
        errors.push(errorOf(pointer, 'notEditable', "Rows can't be added or removed", {}))
      }
    }
  }

  return errors
}

function hasAncestor(pointer: string, set: Set<string>): boolean {
  const parts = pointer.split('/').slice(1, -1)
  let current = ''
  for (const part of parts) {
    current += `/${part}`
    if (set.has(current)) return true
  }
  return false
}

function hasUnshownAncestor(pointer: string, shown: Set<string>, fields: Set<string>): boolean {
  const parts = pointer.split('/').slice(1, -1)
  let current = ''
  for (const part of parts) {
    current += `/${part}`
    if (fields.has(current) && !shown.has(current)) return true
  }
  return false
}

function concretePointers(pattern: string, before: unknown, after: unknown): string[] {
  if (!pattern.includes('*')) return [pattern]
  const star = pattern.indexOf('/*')
  const prefix = pattern.slice(0, star)
  const rest = pattern.slice(star + 2)
  const left = getByPointer(before, prefix)
  const right = getByPointer(after, prefix)
  const count = Math.max(lengthOf(left.value), lengthOf(right.value))
  return Array.from({ length: count }, (_, index) => concretePointers(`${prefix}/${index}${rest}`, before, after)).flat()
}

function lengthOf(value: unknown): number {
  return Array.isArray(value) ? value.length : 0
}

function declaredNames(root: Record<string, unknown>, schema: unknown, names: Set<string>, stack: Set<string>): void {
  const opened = resolveSchema(root, schema, stack)
  if (!opened) return
  try {
    const resolved = opened.node
    if (isPlainObject(resolved.properties)) {
      for (const name of ownKeys(resolved.properties)) names.add(name)
    }
    if (Array.isArray(resolved.allOf)) {
      for (const branch of resolved.allOf) declaredNames(root, branch, names, stack)
    }
    // Stryker disable next-line ConditionalExpression: a non-object then branch is ignored by resolveSchema, so this check adds no names
    if (isPlainObject(resolved.then)) declaredNames(root, resolved.then, names, stack)
    // Stryker disable next-line ConditionalExpression: a non-object else branch is ignored by resolveSchema, so this check adds no names
    if (isPlainObject(resolved.else)) declaredNames(root, resolved.else, names, stack)
  } finally {
    opened.release()
  }
}

/** Keys the schema does not declare are not editable when additionalProperties is not false. */
function flagUndeclared(
  root: Record<string, unknown>,
  schema: unknown,
  value: unknown,
  pointer: string,
  before: unknown,
  creating: boolean,
  errors: SchemaError[],
  stack: Set<string>,
): void {
  const opened = resolveSchema(root, schema, stack)
  if (!opened) return
  const resolved = opened.node
  try {
  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      flagUndeclared(root, resolved.items, item, `${pointer}/${index}`, before, creating, errors, stack)
    })
    return
  }
  if (!isPlainObject(value) || resolved.additionalProperties === false) {
    if (isPlainObject(value) && isPlainObject(resolved.properties)) {
      for (const name of ownKeys(resolved.properties)) {
        // Stryker disable next-line ConditionalExpression: a missing property is not a value, and flagUndeclared ignores undefined
        if (!Object.hasOwn(value, name)) continue
        flagUndeclared(root, readOwn(resolved.properties, name), readOwn(value, name), joinPointer(pointer, name), before, creating, errors, stack)
      }
    }
    return
  }
  const names = new Set<string>()
  declaredNames(root, resolved, names, stack)
  for (const key of ownKeys(value)) {
    if (UNSAFE.has(key) || names.has(key)) continue
    const child = joinPointer(pointer, key)
    const current = readOwn(value, key)
    if (creating) {
      errors.push(errorOf(child, 'notEditable', "This field can't be submitted", {}))
      continue
    }
    const previous = getByPointer(before, child)
    if (!previous.found || !deepEqual(previous.value, current)) {
      errors.push(errorOf(child, 'notEditable', "This field can't be changed", {}))
    }
  }
  if (isPlainObject(resolved.properties)) {
    for (const name of ownKeys(resolved.properties)) {
      // Stryker disable next-line ConditionalExpression: a missing property is not a value, and flagUndeclared ignores undefined
      if (!Object.hasOwn(value, name)) continue
      flagUndeclared(root, readOwn(resolved.properties, name), readOwn(value, name), joinPointer(pointer, name), before, creating, errors, stack)
    }
  }
  } finally {
    opened.release()
  }
}
