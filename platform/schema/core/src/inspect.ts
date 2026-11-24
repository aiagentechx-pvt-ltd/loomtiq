import { nestedTooDeep } from './guards.js'
import { decimalProblems } from './decimal.js'
import { isPlainObject, ownKeys, readOwn } from './json.js'
import { BUILTIN_FORMAT_SET, DRAFT_07, LIMITS } from './limits.js'
import { getByPointer, joinPointer } from './pointer.js'
import { problem, type SchemaProblem } from './problem.js'
import type { Tier, TierFinding } from './types.js'
import { findUnsafeKeys } from './unsafe.js'
import { utf8Length } from './utf8.js'

export const TIER_C_KEYWORDS = new Set([
  'oneOf',
  'anyOf',
  'not',
  'patternProperties',
  'additionalItems',
  'contains',
  '$defs',
  'dependentRequired',
  'dependentSchemas',
  'unevaluatedProperties',
  'unevaluatedItems',
  'prefixItems',
  'contentMediaType',
  'contentEncoding',
])

const KNOWN = new Set([
  '$schema',
  '$id',
  '$ref',
  '$comment',
  'id',
  'title',
  'description',
  'default',
  'examples',
  'readOnly',
  'writeOnly',
  'deprecated',
  'type',
  'enum',
  'const',
  'properties',
  'required',
  'additionalProperties',
  'items',
  'minItems',
  'maxItems',
  'uniqueItems',
  'minLength',
  'maxLength',
  'pattern',
  'format',
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'multipleOf',
  'dependencies',
  'allOf',
  'if',
  'then',
  'else',
  'definitions',
  'minProperties',
  'maxProperties',
  'x-loomtiq',
  ...TIER_C_KEYWORDS,
])

export const TIER_B_ANNOTATIONS = new Set([
  '$id',
  '$comment',
  'id',
  'writeOnly',
  'deprecated',
  'minProperties',
  'maxProperties',
])

const CONSTRAINT = new Set([
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'multipleOf',
  'minLength',
  'maxLength',
  'pattern',
  'format',
  'enum',
  'const',
  'type',
  'minItems',
  'maxItems',
  'uniqueItems',
  'default',
  'title',
  'description',
  'readOnly',
  'examples',
  'x-loomtiq',
])

export interface SchemaInspection {
  tier: Tier
  findings: TierFinding[]
  problems: SchemaProblem[]
  warnings: SchemaProblem[]
  unknownKeywords: string[]
}

export function inspectSchema(
  schema: unknown,
  options?: { formats?: readonly string[] },
): SchemaInspection {
  const findings: TierFinding[] = []
  const problems: SchemaProblem[] = []
  const warnings: SchemaProblem[] = []
  const unknown = new Set<string>()
  if (!isPlainObject(schema)) {
    problems.push(problem('error', 'SCHEMA', '', 'Data Schema must be an object'))
    return { tier: 'C', findings, problems, warnings, unknownKeywords: [] }
  }

  let bytes = 0
  try {
    bytes = utf8Length(JSON.stringify(schema))
  } catch {
    problems.push(problem('error', 'SCHEMA', '', 'Data Schema is not serialisable JSON'))
    return { tier: 'C', findings, problems, warnings, unknownKeywords: [] }
  }
  if (bytes > LIMITS.maxSchemaBytes) {
    problems.push(
      problem('error', 'LIMIT', '', `Schema is larger than the ${LIMITS.maxSchemaBytes} byte limit`),
    )
  }
  if (nestedTooDeep(schema)) {
    problems.push(
      problem('error', 'LIMIT', '', `Schema is nested deeper than ${LIMITS.maxRecordDepth} levels`),
    )
    return { tier: 'C', findings, problems, warnings, unknownKeywords: [] }
  }

  for (const hit of findUnsafeKeys(schema)) {
    problems.push(
      problem('error', 'UNSAFE_KEY', hit.pointer, `Field name "${hit.key}" is not allowed`),
    )
  }

  const formats = new Set<string>([...BUILTIN_FORMAT_SET, ...(options?.formats ?? [])])
  let propertyCount = 0
  walk(schema, schema, '', 1, undefined, new Set(), findings, problems, warnings, unknown, formats, (count) => {
    propertyCount += count
  })
  problems.push(...checkInheritedRequired(schema))
  if (propertyCount > LIMITS.maxPropertiesTotal) {
    problems.push(
      problem('error', 'LIMIT', '', `Schema has more than ${LIMITS.maxPropertiesTotal} properties`),
    )
  }

  const tier: Tier = findings.some((finding) => finding.tier === 'C')
    ? 'C'
    : findings.some((finding) => finding.tier === 'B')
      ? 'B'
      : 'A'
  return { tier, findings, problems, warnings, unknownKeywords: [...unknown] }
}

function walk(
  root: Record<string, unknown>,
  schema: unknown,
  pointer: string,
  depth: number,
  scope: Set<string> | undefined,
  refStack: Set<string>,
  findings: TierFinding[],
  problems: SchemaProblem[],
  warnings: SchemaProblem[],
  unknown: Set<string>,
  formats: Set<string>,
  addProperties: (count: number) => void,
): void {
  if (!isPlainObject(schema)) return
  if (depth > LIMITS.maxDepth) {
    const message = `Schema is nested deeper than ${LIMITS.maxDepth} levels`
    if (!problems.some((item) => item.code === 'LIMIT' && item.message === message)) {
      problems.push(problem('error', 'LIMIT', pointer, message))
    }
    return
  }

  if (pointer === '' && Object.hasOwn(schema, '$schema') && schema.$schema !== DRAFT_07) {
    findings.push({
      tier: 'C',
      pointer,
      keyword: '$schema',
      message: 'Only JSON Schema draft-07 is supported',
    })
  }

  for (const key of ownKeys(schema)) {
    if (!KNOWN.has(key) && key !== 'x-loomtiq') {
      unknown.add(key)
      findings.push({
        tier: 'B',
        pointer,
        keyword: key,
        message: `Keyword "${key}" is kept and is not part of the v1 profile`,
      })
      warnings.push(problem('warning', 'UNKNOWN_KEYWORD', pointer, `Unknown keyword "${key}"`))
    } else if (TIER_C_KEYWORDS.has(key)) {
      findings.push({
        tier: 'C',
        pointer,
        keyword: key,
        message: `Keyword "${key}" is not supported`,
      })
    } else if (TIER_B_ANNOTATIONS.has(key)) {
      findings.push({
        tier: 'B',
        pointer,
        keyword: key,
        message: `Keyword "${key}" is read-only in the designer`,
      })
    }
  }

  if (typeof schema.format === 'string') {
    if (schema.format === 'data-url') {
      findings.push({
        tier: 'C',
        pointer,
        keyword: 'format',
        message: 'File data is not supported',
      })
    } else if (!formats.has(schema.format)) {
      problems.push(
        problem('error', 'UNKNOWN_FORMAT', pointer, `Unknown format "${schema.format}"`),
      )
    }
  }

  if (typeof schema.pattern === 'string' && schema.pattern.length > LIMITS.maxPatternLength) {
    problems.push(
      problem('error', 'LIMIT', pointer, `Pattern is longer than ${LIMITS.maxPatternLength} characters`),
    )
  }
  if (isPlainObject(schema.patternProperties)) {
    for (const key of ownKeys(schema.patternProperties)) {
      if (key.length > LIMITS.maxPatternLength) {
        problems.push(
          problem('error', 'LIMIT', pointer, `Pattern is longer than ${LIMITS.maxPatternLength} characters`),
        )
      }
    }
  }

  problems.push(...decimalProblems(schema, pointer))

  if (Array.isArray(schema.enum) && schema.enum.length > LIMITS.maxEnumValues) {
    problems.push(
      problem('error', 'LIMIT', pointer, `This field has more than ${LIMITS.maxEnumValues} allowed values`),
    )
  }

  classifyType(schema, pointer, findings)
  classifyBounds(schema, pointer, findings)
  classifyAdditional(schema, pointer, findings)
  classifyItems(schema, pointer, findings)
  classifyDependencies(schema, pointer, findings)
  const available = propertyNames(schema)
  const conditionScope = available ?? scope
  classifyCondition(schema, pointer, findings, conditionScope)
  if (available && available.size > LIMITS.maxPropertiesPerObject) {
    problems.push(
      problem(
        'error',
        'LIMIT',
        pointer,
        `This object has more than ${LIMITS.maxPropertiesPerObject} properties`,
      ),
    )
  }
  if (available) addProperties(available.size)
  for (const name of available ?? []) {
    if (name.startsWith('$')) {
      problems.push(
        problem('error', 'RESERVED_NAME', joinPointer(pointer, name), 'Field names starting with $ are reserved'),
      )
    }
  }

  if (typeof schema.$ref === 'string') {
    followRef(root, schema.$ref, pointer, depth, scope, refStack, findings, problems, warnings, unknown, formats, addProperties)
  }

  const properties = isPlainObject(schema.properties) ? schema.properties : undefined
  if (properties) {
    for (const name of ownKeys(properties)) {
      walk(root, readOwn(properties, name), joinPointer(pointer, name), depth + 1, undefined, refStack, findings, problems, warnings, unknown, formats, addProperties)
    }
  }
  if (isPlainObject(schema.items)) {
    walk(root, schema.items, pointer === '' ? '/*' : `${pointer}/*`, depth + 1, undefined, refStack, findings, problems, warnings, unknown, formats, addProperties)
  } else if (Array.isArray(schema.items)) {
    schema.items.forEach((item, index) => {
      walk(root, item, `${pointer}/${index}`, depth + 1, undefined, refStack, findings, problems, warnings, unknown, formats, addProperties)
    })
  }
  if (isPlainObject(schema.additionalProperties)) {
    walk(root, schema.additionalProperties, `${pointer}/additionalProperties`, depth + 1, undefined, refStack, findings, problems, warnings, unknown, formats, addProperties)
  }
  for (const key of ['if', 'then', 'else'] as const) {
    if (isPlainObject(schema[key])) {
      walk(root, schema[key], `${pointer}/${key}`, depth, conditionScope, refStack, findings, problems, warnings, unknown, formats, addProperties)
    }
  }
  if (Array.isArray(schema.allOf)) {
    schema.allOf.forEach((item, index) => {
      walk(root, item, `${pointer}/allOf/${index}`, depth, conditionScope, refStack, findings, problems, warnings, unknown, formats, addProperties)
    })
  }
  for (const keyword of ['oneOf', 'anyOf'] as const) {
    if (Array.isArray(schema[keyword])) {
      schema[keyword].forEach((item, index) => {
        walk(root, item, `${pointer}/${keyword}/${index}`, depth, conditionScope, refStack, findings, problems, warnings, unknown, formats, addProperties)
      })
    }
  }
  if (isPlainObject(schema.not)) {
    walk(root, schema.not, `${pointer}/not`, depth, conditionScope, refStack, findings, problems, warnings, unknown, formats, addProperties)
  }
  if (isPlainObject(schema.definitions)) {
    for (const name of ownKeys(schema.definitions)) {
      walk(root, readOwn(schema.definitions, name), `/definitions/${name}`, 1, undefined, refStack, findings, problems, warnings, unknown, formats, addProperties)
    }
  }
}

function followRef(
  root: Record<string, unknown>,
  ref: string,
  pointer: string,
  depth: number,
  scope: Set<string> | undefined,
  refStack: Set<string>,
  findings: TierFinding[],
  problems: SchemaProblem[],
  warnings: SchemaProblem[],
  unknown: Set<string>,
  formats: Set<string>,
  addProperties: (count: number) => void,
): void {
  if (ref === '#') {
    problems.push(problem('error', 'ROOT_REF', pointer, 'A $ref to the document root is not allowed'))
    return
  }
  if (!ref.startsWith('#/')) {
    problems.push(problem('error', 'REMOTE_REF', pointer, 'Remote $ref is not allowed'))
    return
  }
  if (!ref.startsWith('#/definitions/')) {
    findings.push({
      tier: 'C',
      pointer,
      keyword: '$ref',
      message: 'Only local $ref to #/definitions/ is supported',
    })
    return
  }
  findings.push({
    tier: 'B',
    pointer,
    keyword: '$ref',
    message: 'Local $ref is read-only in the designer',
  })
  if (refStack.has(ref)) {
    problems.push(problem('error', 'RECURSIVE_REF', pointer, 'Recursive $ref is not allowed'))
    return
  }
  const target = getByPointer(root, ref.slice(1))
  if (!target.found || !isPlainObject(target.value)) {
    problems.push(problem('error', 'BROKEN_REF', pointer, `Missing $ref ${ref}`))
    return
  }
  refStack.add(ref)
  walk(root, target.value, pointer, depth, scope, refStack, findings, problems, warnings, unknown, formats, addProperties)
  refStack.delete(ref)
}

function propertyNames(schema: Record<string, unknown>): Set<string> | undefined {
  if (!isPlainObject(schema.properties)) return undefined
  return new Set(ownKeys(schema.properties))
}

function classifyType(schema: Record<string, unknown>, pointer: string, findings: TierFinding[]): void {
  const type = schema.type
  if (!Array.isArray(type)) return
  const nullable = type.length === 2 && type.includes('null') && type.some((item) => typeof item === 'string' && item !== 'null')
  if (!nullable) {
    findings.push({
      tier: 'B',
      pointer,
      keyword: 'type',
      message: 'Only a single type, or a type plus null, is part of the v1 profile',
    })
  }
}

function classifyBounds(schema: Record<string, unknown>, pointer: string, findings: TierFinding[]): void {
  for (const key of ['exclusiveMinimum', 'exclusiveMaximum'] as const) {
    if (typeof schema[key] === 'boolean') {
      findings.push({
        tier: 'C',
        pointer,
        keyword: key,
        message: `${key} must be a number in draft-07`,
      })
    }
  }
}

function classifyAdditional(schema: Record<string, unknown>, pointer: string, findings: TierFinding[]): void {
  if (isPlainObject(schema.additionalProperties)) {
    findings.push({
      tier: 'C',
      pointer,
      keyword: 'additionalProperties',
      message: 'additionalProperties as a schema is not supported',
    })
  }
}

function classifyItems(schema: Record<string, unknown>, pointer: string, findings: TierFinding[]): void {
  if (Array.isArray(schema.items)) {
    findings.push({
      tier: 'C',
      pointer,
      keyword: 'items',
      message: 'Tuple items are not supported',
    })
  }
}

function classifyDependencies(schema: Record<string, unknown>, pointer: string, findings: TierFinding[]): void {
  if (!isPlainObject(schema.dependencies)) return
  for (const name of ownKeys(schema.dependencies)) {
    const value = readOwn(schema.dependencies, name)
    if (Array.isArray(value) && value.every((item) => typeof item === 'string')) continue
    findings.push({
      tier: 'C',
      pointer,
      keyword: 'dependencies',
      message: 'Schema dependencies are not supported',
    })
    return
  }
}

function classifyCondition(
  schema: Record<string, unknown>,
  pointer: string,
  findings: TierFinding[],
  parent: Set<string> | undefined,
): void {
  if (!isPlainObject(schema.if) && !isPlainObject(schema.then) && !isPlainObject(schema.else)) return
  if (!isPlainObject(schema.if) || !isFr23If(schema.if)) {
    findings.push({
      tier: 'B',
      pointer,
      keyword: 'if',
      message: 'This condition is outside the v1 profile and is read-only in the designer',
    })
    return
  }
  const names = parent ?? new Set<string>()
  if (isPlainObject(schema.then) && !isFr23Branch(schema.then, names)) {
    findings.push({
      tier: 'B',
      pointer,
      keyword: 'then',
      message: 'This condition adds fields and is read-only in the designer',
    })
  }
  if (isPlainObject(schema.else) && !isFr23Branch(schema.else, names)) {
    findings.push({
      tier: 'B',
      pointer,
      keyword: 'else',
      message: 'This condition is outside the v1 profile and is read-only in the designer',
    })
  }
}

function isFr23If(ifSchema: Record<string, unknown>): boolean {
  if (ownKeys(ifSchema).some((key) => key !== 'properties' && key !== 'required')) return false
  if (!Array.isArray(ifSchema.required) || ifSchema.required.length !== 1) return false
  const field = ifSchema.required[0]
  if (typeof field !== 'string' || !isPlainObject(ifSchema.properties)) return false
  const names = ownKeys(ifSchema.properties)
  if (names.length !== 1 || names[0] !== field) return false
  const fieldSchema = readOwn(ifSchema.properties, field)
  if (!isPlainObject(fieldSchema)) return false
  const keys = ownKeys(fieldSchema)
  if (keys.length !== 1) return false
  const key = keys[0]
  if (key === 'const') return true
  if (key === 'enum' && Array.isArray(fieldSchema.enum)) return true
  return key === 'minLength' && fieldSchema.minLength === 1
}

function isFr23Branch(branch: Record<string, unknown>, parent: Set<string>): boolean {
  if (ownKeys(branch).some((key) => key !== 'required' && key !== 'properties')) return false
  if (branch.required !== undefined && !Array.isArray(branch.required)) return false
  if (branch.properties === undefined) return true
  if (!isPlainObject(branch.properties)) return false
  for (const name of ownKeys(branch.properties)) {
    if (!parent.has(name)) return false
    const sub = readOwn(branch.properties, name)
    if (!isPlainObject(sub)) return false
    if (ownKeys(sub).some((key) => !CONSTRAINT.has(key))) return false
  }
  return true
}

/**
 * `then: { required }` names a property defined on the parent object. Ajv's
 * strictRequired rejects that shape, so the check lives here instead.
 */
export function checkInheritedRequired(schema: unknown): SchemaProblem[] {
  const problems: SchemaProblem[] = []
  walkRequired(schema, '', undefined, problems)
  return problems
}

function walkRequired(
  schema: unknown,
  pointer: string,
  inherited: Set<string> | undefined,
  problems: SchemaProblem[],
): void {
  if (!isPlainObject(schema)) return
  const own = propertyNames(schema)
  const available = own ?? inherited
  if (Array.isArray(schema.required)) {
    for (const name of schema.required) {
      if (typeof name !== 'string' || !available?.has(name)) {
        problems.push(
          problem('error', 'UNDEFINED_REQUIRED', pointer, `Required property "${String(name)}" is not defined`),
        )
      }
    }
  }
  const next = own ?? inherited
  if (own && isPlainObject(schema.properties)) {
    for (const name of ownKeys(schema.properties)) {
      walkRequired(readOwn(schema.properties, name), joinPointer(pointer, name), undefined, problems)
    }
  }
  if (isPlainObject(schema.items)) walkRequired(schema.items, `${pointer}/*`, undefined, problems)
  for (const key of ['if', 'then', 'else'] as const) {
    if (isPlainObject(schema[key])) walkRequired(schema[key], `${pointer}/${key}`, next, problems)
  }
  if (Array.isArray(schema.allOf)) {
    schema.allOf.forEach((item, index) => walkRequired(item, `${pointer}/allOf/${index}`, next, problems))
  }
  if (isPlainObject(schema.definitions)) {
    for (const name of ownKeys(schema.definitions)) {
      walkRequired(readOwn(schema.definitions, name), `/definitions/${name}`, undefined, problems)
    }
  }
}
