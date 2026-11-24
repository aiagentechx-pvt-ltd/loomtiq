import { isPlainObject, ownKeys, readOwn } from './json.js'
import { resolveSchema } from './map-errors.js'
import { joinPointer } from './pointer.js'

export interface ConditionalBranch {
  /** Pointer of the object that owns `name`. `''` is the schema this walk started at. */
  parent: string
  name: string
  /** The `if` schema. Evaluated against the parent object. */
  when: Record<string, unknown>
  /** True when the branch is the `else` arm (the `if` schema does not match). */
  negate: boolean
  schema: Record<string, unknown>
  required: boolean
  /** True when `name` is not one of the parent object's own `properties`. */
  added: boolean
}

const cache = new WeakMap<object, ConditionalBranch[]>()
const MAX_DEPTH = 32

/** `if`/`then`/`else` property branches. Local `$ref`s are followed. Cycles yield no further branches. */
export function conditionalBranches(schema: unknown): ConditionalBranch[] {
  if (!isPlainObject(schema)) return []
  const cached = cache.get(schema)
  if (cached) return cached
  const branches: ConditionalBranch[] = []
  walk(schema, schema, '', branches, new Set(), 0)
  cache.set(schema, branches)
  return branches
}

function walk(
  root: Record<string, unknown>,
  schema: unknown,
  pointer: string,
  branches: ConditionalBranch[],
  stack: Set<string>,
  depth: number,
): void {
  if (depth > MAX_DEPTH) return
  const opened = resolveSchema(root, schema, stack)
  if (!opened) return
  try {
    const node = opened.node
    const base = new Set<string>()
    if (isPlainObject(node.properties)) {
      for (const name of ownKeys(node.properties)) base.add(name)
    }
    if (Array.isArray(node.allOf)) {
      for (const branch of node.allOf) {
        addConditional(root, branch, pointer, base, branches, stack)
        walk(root, branch, pointer, branches, stack, depth + 1)
      }
    }
    if (isPlainObject(node.properties)) {
      for (const name of ownKeys(node.properties)) {
        walk(root, readOwn(node.properties, name), joinPointer(pointer, name), branches, stack, depth + 1)
      }
    }
    walk(root, node.items, `${pointer}/*`, branches, stack, depth + 1)
    walk(root, node.then, pointer, branches, stack, depth + 1)
    walk(root, node.else, pointer, branches, stack, depth + 1)
  } finally {
    opened.release()
  }
}

function addConditional(
  root: Record<string, unknown>,
  schema: unknown,
  pointer: string,
  base: Set<string>,
  branches: ConditionalBranch[],
  stack: Set<string>,
): void {
  const opened = resolveSchema(root, schema, stack)
  if (!opened) return
  if (!isPlainObject(opened.node.if)) {
    opened.release()
    return
  }
  try {
    const when = opened.node.if as Record<string, unknown>
    takeProperties(root, opened.node.then, pointer, base, when, false, branches, stack)
    takeProperties(root, opened.node.else, pointer, base, when, true, branches, stack)
  } finally {
    opened.release()
  }
}

/**
 * Property names this object defines more than once, through its own `properties`
 * and plain `allOf` branches. `then` and `else` are conditional, so they are not
 * counted. The first definition is the one `propertySchemaAt` returns.
 */
export function repeatedPropertyNames(schema: unknown): string[] {
  const counts = new Map<string, number>()
  countAlwaysApplied(schema, schema, counts, new Set(), new Set(), 0)
  const names: string[] = []
  for (const [name, count] of counts) {
    if (count > 1) names.push(name)
  }
  return names
}

function countAlwaysApplied(
  root: unknown,
  schema: unknown,
  counts: Map<string, number>,
  trail: Set<object>,
  stack: Set<string>,
  depth: number,
): void {
  if (depth > MAX_DEPTH) return
  const opened = resolveSchema(root as Record<string, unknown>, schema, stack)
  if (!opened) return
  const revisited = trail.has(opened.node)
  trail.add(opened.node)
  try {
    if (revisited) return
    if (isPlainObject(opened.node.properties)) {
      for (const name of ownKeys(opened.node.properties)) {
        const previous = counts.get(name)
        counts.set(name, previous === undefined ? 1 : previous + 1)
      }
    }
    if (Array.isArray(opened.node.allOf)) {
      for (const branch of opened.node.allOf) {
        countAlwaysApplied(root, branch, counts, trail, stack, depth + 1)
      }
    }
  } finally {
    if (!revisited) trail.delete(opened.node)
    opened.release()
  }
}

/** Property names placed on this object, including plain `allOf` and `then`/`else` arms. */
export function placedPropertyNames(schema: unknown): string[] {
  const names: string[] = []
  const seen = new Set<string>()
  visitObjectLevel(schema as Record<string, unknown>, schema, new Set(), 0, (node) => {
    if (!isPlainObject(node.properties)) return
    for (const name of ownKeys(node.properties)) {
      if (seen.has(name)) continue
      seen.add(name)
      names.push(name)
    }
  })
  return names
}

/** First schema for `name` on this object: own `properties`, then `allOf`, then `then`/`else`. */
export function propertySchemaAt(schema: unknown, name: string): Record<string, unknown> | undefined {
  let found: Record<string, unknown> | undefined
  visitObjectLevel(schema as Record<string, unknown>, schema, new Set(), 0, (node, root, stack) => {
    if (found) return
    if (!isPlainObject(node.properties)) return
    const child = readOwn(node.properties, name)
    if (!isPlainObject(child)) return
    const resolved = resolveSchema(root, child, stack)
    found = resolved?.node ?? child
    resolved?.release()
  })
  return found
}

function visitObjectLevel(
  root: Record<string, unknown>,
  schema: unknown,
  stack: Set<string>,
  depth: number,
  visit: (node: Record<string, unknown>, root: Record<string, unknown>, stack: Set<string>) => void,
): void {
  if (depth > MAX_DEPTH) return
  const opened = resolveSchema(root, schema, stack)
  if (!opened) return
  try {
    visit(opened.node, root, stack)
    if (Array.isArray(opened.node.allOf)) {
      for (const branch of opened.node.allOf) visitObjectLevel(root, branch, stack, depth + 1, visit)
    }
    visitObjectLevel(root, opened.node.then, stack, depth + 1, visit)
    visitObjectLevel(root, opened.node.else, stack, depth + 1, visit)
  } finally /* Stryker disable next-line all: a repeated $ref resolves to the same properties, so releasing it cannot change the placed names */ { opened.release() }
}

function takeProperties(
  root: Record<string, unknown>,
  schema: unknown,
  pointer: string,
  base: Set<string>,
  when: Record<string, unknown>,
  negate: boolean,
  branches: ConditionalBranch[],
  stack: Set<string>,
): void {
  const opened = resolveSchema(root, schema, stack)
  if (!opened) return
  try {
    const node = opened.node
    const required = new Set<string>()
    if (Array.isArray(node.required)) {
      for (const name of node.required) {
        // Stryker disable next-line ConditionalExpression: a non-string required entry cannot match a property name
        if (typeof name === 'string') required.add(name)
      }
    }
    if (!isPlainObject(node.properties)) return
    for (const name of ownKeys(node.properties)) {
      const child = readOwn(node.properties, name)
      if (!isPlainObject(child)) continue
      const resolved = resolveSchema(root, child, stack)
      const propertySchema = resolved?.node ?? child
      resolved?.release()
      branches.push({
        parent: pointer,
        name,
        when,
        negate,
        schema: propertySchema,
        required: required.has(name),
        added: !base.has(name),
      })
    }
  } finally {
    opened.release()
  }
}
