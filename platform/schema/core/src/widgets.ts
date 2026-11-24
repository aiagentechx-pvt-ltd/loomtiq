import { decimalSpecOf } from './decimal.js'
import { isPlainObject } from './json.js'
import { RJSF_WIDGETS, RJSF_WIDGET_COMPONENT_SET, TIER_C_WIDGETS } from './profile/rjsf-catalog.js'

export const LMTQ_WIDGETS = ['money', 'switch', 'dataset-lookup'] as const
export const DISPLAYS = [
  'text',
  'number',
  'tag',
  'badge',
  'currency',
  'date',
  'confidence',
  'link',
  'count',
  'lookup',
  'tags',
  'grid',
] as const

const DISPLAY_SET = new Set<string>(DISPLAYS)
const LMTQ_WIDGET_SET = new Set<string>(LMTQ_WIDGETS)

export type FieldKind =
  | 'string'
  | 'number'
  | 'integer'
  | 'boolean'
  | 'object'
  | 'enum-array'
  | 'object-array'
  | 'array'
  | 'empty'

export function fieldKind(schema: Record<string, unknown>): FieldKind {
  const type = primaryType(schema)
  if (type === 'array') {
    if (!isPlainObject(schema.items)) return 'array'
    if (schema.items.type === 'object' || isPlainObject(schema.items.properties)) return 'object-array'
    if (Array.isArray(schema.items.enum)) return 'enum-array'
    return 'array'
  }
  if (type === 'string' || type === 'number' || type === 'integer' || type === 'boolean' || type === 'object') {
    return type
  }
  return 'empty'
}

export function primaryType(schema: Record<string, unknown>): string | undefined {
  const type = schema.type
  if (typeof type === 'string') return type
  if (Array.isArray(type)) {
    const concrete = type.find((item) => item !== 'null' && typeof item === 'string')
    return typeof concrete === 'string' ? concrete : undefined
  }
  if (isPlainObject(schema.properties)) return 'object'
  return undefined
}

export function hasEnum(schema: Record<string, unknown>): boolean {
  return Array.isArray(schema.enum)
}

export interface NameIssue {
  code: 'INCOMPATIBLE_WIDGET' | 'UNKNOWN_WIDGET' | 'INCOMPATIBLE_DISPLAY' | 'UNKNOWN_DISPLAY' | 'UNSUPPORTED_KEYWORD'
  message: string
}

export function classifyRjsfWidget(
  widget: string,
  schema: Record<string, unknown>,
  registered: ReadonlySet<string>,
): NameIssue | undefined {
  if (TIER_C_WIDGETS.has(widget)) {
    return { code: 'UNSUPPORTED_KEYWORD', message: `Widget "${widget}" is not supported` }
  }
  const kind = fieldKind(schema)
  const legal = decimalSpecOf(schema) ? new Set(['text', 'hidden']) : widgetsFor(kind)
  if (legal.has(widget)) {
    if ((widget === 'select' || widget === 'radio') && kind === 'string' && !hasEnum(schema)) {
      return { code: 'INCOMPATIBLE_WIDGET', message: `Widget "${widget}" needs allowed values` }
    }
    return undefined
  }
  if (registered.has(widget) || RJSF_WIDGET_COMPONENT_SET.has(widget)) return undefined
  if (knownRjsfWidget(widget) || LMTQ_WIDGET_SET.has(widget)) {
    return { code: 'INCOMPATIBLE_WIDGET', message: `Widget "${widget}" does not apply to this field` }
  }
  return { code: 'UNKNOWN_WIDGET', message: `Widget "${widget}" is not available` }
}

export function classifySchemaWidget(
  widget: string,
  schema: Record<string, unknown>,
  registered: ReadonlySet<string>,
): NameIssue | undefined {
  const kind = fieldKind(schema)
  const legal = decimalSpecOf(schema) ? new Set(['money']) : schemaWidgetsFor(kind)
  if (legal.has(widget)) return undefined
  if (registered.has(widget)) return undefined
  if (LMTQ_WIDGET_SET.has(widget)) {
    return { code: 'INCOMPATIBLE_WIDGET', message: `Widget "${widget}" does not apply to this field` }
  }
  return { code: 'UNKNOWN_WIDGET', message: `Widget "${widget}" is not available` }
}

export function classifyDisplay(
  display: string,
  schema: Record<string, unknown>,
  registered: ReadonlySet<string>,
): NameIssue | undefined {
  if (registered.has(display)) return undefined
  if (!DISPLAY_SET.has(display)) {
    return { code: 'UNKNOWN_DISPLAY', message: `Display "${display}" is not available` }
  }
  const kind = fieldKind(schema)
  const legal = decimalSpecOf(schema) ? new Set(['text', 'number', 'currency', 'tag', 'badge']) : displaysFor(kind)
  if (!legal.has(display)) {
    return { code: 'INCOMPATIBLE_DISPLAY', message: `Display "${display}" does not apply to this field` }
  }
  if (display === 'confidence' && !isUnitInterval(schema)) {
    return { code: 'INCOMPATIBLE_DISPLAY', message: 'Confidence display is only for numbers from 0 to 1' }
  }
  if (display === 'date' && schema.format !== 'date' && schema.format !== 'date-time') {
    return { code: 'INCOMPATIBLE_DISPLAY', message: 'Date display needs a date or date-time field' }
  }
  if (display === 'lookup' && !hasLookup(schema)) {
    return { code: 'INCOMPATIBLE_DISPLAY', message: 'Lookup display needs a lookup field' }
  }
  if (display === 'count' && kind !== 'array' && kind !== 'object-array' && kind !== 'enum-array') {
    return { code: 'INCOMPATIBLE_DISPLAY', message: 'Count display needs a list' }
  }
  return undefined
}

function widgetsFor(kind: FieldKind): Set<string> {
  if (kind === 'string') return new Set(RJSF_WIDGETS.string)
  if (kind === 'number') return new Set(RJSF_WIDGETS.number)
  if (kind === 'integer') return new Set(RJSF_WIDGETS.integer)
  if (kind === 'boolean') return new Set(RJSF_WIDGETS.boolean)
  if (kind === 'enum-array' || kind === 'array' || kind === 'object-array') return new Set(RJSF_WIDGETS.array)
  return new Set()
}

function schemaWidgetsFor(kind: FieldKind): Set<string> {
  if (kind === 'string') return new Set(['dataset-lookup'])
  if (kind === 'number' || kind === 'integer') return new Set(['dataset-lookup'])
  if (kind === 'boolean') return new Set(['switch'])
  return new Set()
}

function displaysFor(kind: FieldKind): Set<string> {
  if (kind === 'string') return new Set(['text', 'tag', 'badge', 'link', 'lookup', 'date'])
  if (kind === 'number' || kind === 'integer') return new Set(['text', 'number', 'confidence', 'tag', 'badge'])
  if (kind === 'boolean') return new Set(['text', 'badge'])
  if (kind === 'enum-array') return new Set(['tags', 'count'])
  if (kind === 'object-array') return new Set(['count', 'grid'])
  if (kind === 'array') return new Set(['count'])
  return new Set(['text'])
}

function knownRjsfWidget(widget: string): boolean {
  return Object.values(RJSF_WIDGETS).some((names) => (names as readonly string[]).includes(widget))
}

function isUnitInterval(schema: Record<string, unknown>): boolean {
  return (
    typeof schema.minimum === 'number' &&
    typeof schema.maximum === 'number' &&
    schema.minimum >= 0 &&
    schema.maximum <= 1
  )
}

function hasLookup(schema: Record<string, unknown>): boolean {
  return isPlainObject(schema['x-loomtiq']) && isPlainObject(schema['x-loomtiq'].lookup)
}
