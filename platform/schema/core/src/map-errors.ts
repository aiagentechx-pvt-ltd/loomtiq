import type { ErrorObject } from 'ajv'
import { decimalSpecOf } from './decimal.js'
import { isPlainObject, readOwn } from './json.js'
import { defaultMessage, fill } from './messages.js'
import { getByPointer, joinPointer, parentPointer, pointerToPath } from './pointer.js'
import { errorOf, type SchemaError } from './problem.js'

export function mapAjvErrors(errors: ErrorObject[] | null | undefined, schema: unknown): SchemaError[] {
  const mapped: SchemaError[] = []
  for (const error of errors ?? []) {
    // Ajv also reports the `if` applicator. Only the inner failure is kept.
    if (error.keyword === 'if') continue
    const params = copyParams(error.params)
    const pointer = pointerFor(error.instancePath ?? '', error.keyword, params)
    const template =
      customMessage(schema, pointer, error.keyword) ??
      decimalMessage(schema, pointer, error.keyword) ??
      defaultMessage(error.keyword, params)
    mapped.push(errorOf(pointer, error.keyword, fill(template, params), params))
  }
  return mapped
}

function pointerFor(instancePath: string, keyword: string, params: Record<string, unknown>): string {
  if (keyword === 'required' && typeof params.missingProperty === 'string') {
    return joinPointer(instancePath, params.missingProperty)
  }
  if (keyword === 'additionalProperties' && typeof params.additionalProperty === 'string') {
    return joinPointer(instancePath, params.additionalProperty)
  }
  if (keyword === 'dependencies' && typeof params.missingProperty === 'string') {
    return joinPointer(instancePath, params.missingProperty)
  }
  return instancePath
}

function copyParams(params: ErrorObject['params']): Record<string, unknown> {
  const copy: Record<string, unknown> = {}
  if (!params || typeof params !== 'object') return copy
  for (const key of Object.keys(params)) {
    const value = readOwn(params, key)
    if (value === undefined || typeof value === 'function') continue
    copy[key] = value
  }
  return copy
}

function customMessage(schema: unknown, pointer: string, keyword: string): string | undefined {
  const node = schemaNode(schema, pointer) ?? schemaNode(schema, parentPointer(pointer))
  if (!node || !isPlainObject(node['x-loomtiq'])) return undefined
  const messages = node['x-loomtiq'].messages
  if (!isPlainObject(messages)) return undefined
  const text = messages[keyword]
  return typeof text === 'string' ? text : undefined
}

/** A decimal field names its scale in the message, so a rejected value says how to fix it. */
function decimalMessage(schema: unknown, pointer: string, keyword: string): string | undefined {
  if (keyword !== 'pattern' && keyword !== 'type') return undefined
  const spec = decimalSpecOf(schemaNode(schema, pointer))
  if (!spec) return undefined
  if (keyword === 'type') return 'Must be a decimal string, not a number'
  const places = spec.scale === 0 ? 'a whole number' : `a number with at most ${spec.scale} decimal places`
  return `Enter ${places}${spec.signed ? '' : ' and no minus sign'}, without grouping or an exponent`
}

const INDEX_SEGMENT = /^(0|[1-9][0-9]*)$/

export interface ResolvedSchema {
  node: Record<string, unknown>
  /** Pop the `$ref`s followed to reach this node. Call after walking its children. */
  release: () => void
}

/**
 * Follow local `$ref`s, pushing each one onto `stack`. A repeated ref is a cycle:
 * the refs followed by this call are removed and the result is `undefined`.
 */
export function resolveSchema(
  root: Record<string, unknown>,
  schema: unknown,
  stack: Set<string>,
): ResolvedSchema | undefined {
  if (!isPlainObject(schema)) return undefined
  let current = schema
  const pushed: string[] = []
  const pop = () => {
    for (const ref of pushed) stack.delete(ref)
  }
  while (typeof current.$ref === 'string' && current.$ref.startsWith('#/')) {
    if (stack.has(current.$ref)) {
      pop()
      return undefined
    }
    stack.add(current.$ref)
    pushed.push(current.$ref)
    const target = getByPointer(root, current.$ref.slice(1))
    if (!target.found || !isPlainObject(target.value)) {
      pop()
      return undefined
    }
    current = target.value
  }
  return { node: current, release: pop }
}

function branches(schema: Record<string, unknown>): unknown[] {
  const found: unknown[] = []
  if (Array.isArray(schema.allOf)) found.push(...schema.allOf)
  if (isPlainObject(schema.then)) found.push(schema.then)
  if (isPlainObject(schema.else)) found.push(schema.else)
  return found
}

function propertyChild(root: Record<string, unknown>, schema: unknown, name: string, stack: Set<string>): unknown {
  const opened = resolveSchema(root, schema, stack)
  if (!opened) return undefined
  try {
    const resolved = opened.node
    if (isPlainObject(resolved.properties) && Object.hasOwn(resolved.properties, name)) {
      return readOwn(resolved.properties, name)
    }
    for (const branch of branches(resolved)) {
      const found = propertyChild(root, branch, name, stack)
      if (found !== undefined) return found
    }
    return undefined
  } finally {
    opened.release()
  }
}

function itemsChild(root: Record<string, unknown>, schema: unknown, stack: Set<string>): unknown {
  const opened = resolveSchema(root, schema, stack)
  if (!opened) return undefined
  try {
    const resolved = opened.node
    if (resolved.items !== undefined) return resolved.items
    for (const branch of branches(resolved)) {
      const found = itemsChild(root, branch, stack)
      if (found !== undefined) return found
    }
    return undefined
  } finally {
    opened.release()
  }
}

/** Data-pointer to the schema node. `$ref`, `allOf`, `then`, and `else` are followed. */
export function schemaNode(schema: unknown, pointer: string): Record<string, unknown> | undefined {
  if (!isPlainObject(schema)) return undefined
  return descend(schema, schema, pointer === '' ? [] : pointerToPath(pointer), new Set())
}

function descend(
  root: Record<string, unknown>,
  schema: unknown,
  segments: string[],
  stack: Set<string>,
): Record<string, unknown> | undefined {
  const opened = resolveSchema(root, schema, stack)
  if (!opened) return undefined
  try {
    const resolved = opened.node
    const [head, ...rest] = segments
    if (head === undefined) return resolved
    if (head === '*' || INDEX_SEGMENT.test(head)) {
      const items = itemsChild(root, resolved, stack)
      if (!isPlainObject(items)) return undefined
      return descend(root, items, rest, stack)
    }
    const child = propertyChild(root, resolved, head, stack)
    if (!isPlainObject(child)) return undefined
    return descend(root, child, rest, stack)
  } finally {
    opened.release()
  }
}
