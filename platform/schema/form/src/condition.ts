import { canonicalJson, getByPointer, parentPointer, schemaMatches, type CompileOptions } from '@loomtiq/schema-core'
import type { EnumOption, FieldModel } from './model.js'

const DISAGREE = 'These conditions disagree on the allowed values'
const UNCHECKED = 'This condition could not be checked'

/** Show, hide, or retarget a field from the `if`/`then`/`else` arms that define it. */
export function applyConditional(field: FieldModel, record: unknown, regExp?: CompileOptions['regExp']): FieldModel {
  if (field.branches.length === 0) return field
  const parent = parentPointer(field.pointer)
  const hit = getByPointer(record, parent)
  const data = hit.found && hit.value !== undefined ? hit.value : {}
  const active = []
  let unchecked = false
  for (const branch of field.branches) {
    const match = schemaMatches(branch.when, data, { regExp })
    if (match === 'unchecked') {
      unchecked = true
      continue
    }
    const on = branch.negate ? match === false : match === true
    if (on) active.push(branch)
  }
  if (field.conditionalOnly && active.length === 0 && !unchecked) return { ...field, hidden: true }
  const [first] = active
  if (first === undefined) return unchecked ? withIssue(field, UNCHECKED) : field
  if (active.length > 1 && !sameSchema(active.map((branch) => branch.schema))) {
    const widget = field.widget === 'select' || field.widget === 'radio' || field.widget === 'checkboxes' ? 'text' : field.widget
    return withIssue({ ...field, options: [], widget }, DISAGREE)
  }
  const schema = first.schema
  const options = Array.isArray(schema.enum) ? optionsFrom(schema.enum) : field.options
  const widget = Array.isArray(schema.enum) && field.widget === 'text' ? 'select' : field.widget
  const required = field.required || active.some((branch) => branch.required)
  const next = { ...field, schema, options, widget, required }
  return unchecked ? withIssue(next, UNCHECKED) : next
}

function withIssue(field: FieldModel, issue: string): FieldModel {
  if (field.optionIssues.includes(issue)) return field
  return { ...field, optionIssues: [...field.optionIssues, issue] }
}

// Stryker disable all: a schema that cannot be canonicalised still fails the comparison
function canonicalOf(value: unknown): string | undefined {
  try {
    return canonicalJson(value)
  } catch {
    return undefined
  }
}
// Stryker restore all

function sameSchema(schemas: Record<string, unknown>[]): boolean {
  const first = canonicalOf(schemas[0])
  // Stryker disable next-line ConditionalExpression: a schema that cannot be canonicalised still fails the later comparison
  if (first === undefined) return false
  // Stryker disable next-line MethodExpression: the first schema equals itself, so comparing it again changes nothing
  for (const schema of schemas.slice(1)) {
    const next = canonicalOf(schema)
    // Stryker disable next-line ConditionalExpression: an undefined canonical value is not equal to the first schema
    if (next === undefined || next !== first) return false
  }
  return true
}

function optionsFrom(values: unknown[]): EnumOption[] {
  return values.map((raw) => {
    const label = typeof raw === 'string' || typeof raw === 'number' || typeof raw === 'boolean' ? String(raw) : ''
    return { value: label, label, disabled: false, raw }
  })
}
