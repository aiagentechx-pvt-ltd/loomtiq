import {
  DISPLAYS,
  LMTQ_WIDGETS,
  RJSF_WIDGETS,
  TIER_B_WIDGETS,
  TIER_C_WIDGETS,
  classifyDisplay,
  classifySchemaWidget,
  classifyRjsfWidget,
  fieldKind,
  type FieldKind,
} from '@loomtiq/schema-core'
import { isRecord, readOwn } from './tree.js'
import type { DesignerDoc } from './types.js'

export interface SectionView {
  id: string
  title: string
  columns: 1 | 2 | 3
  fields: string[]
}

export interface FieldView {
  name: string
  pointer: string
  title: string
  placed: boolean
  kind: FieldKind
}

export function sectionsOf(doc: DesignerDoc): SectionView[] {
  const root = readOwn(doc.uiSchema, 'ui:loomtiq')
  if (!isRecord(root) || !Array.isArray(root.sections)) return []
  const sections: SectionView[] = []
  for (const section of root.sections) {
    if (!isRecord(section) || typeof section.id !== 'string') continue
    const columns = section.columns === 2 || section.columns === 3 ? section.columns : 1
    const fields = Array.isArray(section.fields) ? section.fields.filter((field): field is string => typeof field === 'string') : []
    sections.push({
      id: section.id,
      title: typeof section.title === 'string' ? section.title : section.id,
      columns,
      fields,
    })
  }
  return sections
}

export function fieldsOf(doc: DesignerDoc): FieldView[] {
  const properties = readOwn(doc.dataSchema, 'properties')
  if (!isRecord(properties)) return []
  const placed = new Set(sectionsOf(doc).flatMap((section) => section.fields))
  const fields: FieldView[] = []
  for (const name of Object.keys(properties)) {
    const schema = readOwn(properties, name)
    if (!isRecord(schema)) continue
    const pointer = `/${name}`
    const title = typeof schema.title === 'string' ? schema.title : name
    fields.push({ name, pointer, title, placed: placed.has(pointer), kind: fieldKind(schema) })
  }
  return fields
}

export function purposeOf(doc: DesignerDoc): 'edit' | 'submit' {
  const root = readOwn(doc.uiSchema, 'ui:loomtiq')
  if (isRecord(root) && root.purpose === 'submit') return 'submit'
  return 'edit'
}

export function propertySchema(doc: DesignerDoc, pointer: string): Record<string, unknown> | undefined {
  const name = pointer.startsWith('/') ? pointer.slice(1) : pointer
  if (name.includes('/')) return undefined
  const properties = readOwn(doc.dataSchema, 'properties')
  if (!isRecord(properties)) return undefined
  const schema = readOwn(properties, name)
  return isRecord(schema) ? schema : undefined
}

export function rjsfWidgetChoices(schema: Record<string, unknown>): string[] {
  const kind = fieldKind(schema)
  const list =
    kind === 'string'
      ? RJSF_WIDGETS.string
      : kind === 'number'
        ? RJSF_WIDGETS.number
        : kind === 'integer'
          ? RJSF_WIDGETS.integer
          : kind === 'boolean'
            ? RJSF_WIDGETS.boolean
            : kind === 'enum-array'
              ? RJSF_WIDGETS.array
              : []
  return list.filter(
    (name) => !TIER_B_WIDGETS.has(name) && !TIER_C_WIDGETS.has(name) && classifyRjsfWidget(name, schema, new Set()) === undefined,
  )
}

export function schemaWidgetChoices(schema: Record<string, unknown>, registered: readonly string[]): string[] {
  const known = new Set(registered)
  const lookup = isRecord(schema['x-loomtiq']) && isRecord(schema['x-loomtiq'].lookup)
  return [...LMTQ_WIDGETS, ...registered].filter((name, index, all) => {
    if (all.indexOf(name) !== index) return false
    if (name === 'dataset-lookup' && !lookup) return false
    return classifySchemaWidget(name, schema, known) === undefined
  })
}

export function displayChoices(schema: Record<string, unknown>, registered: readonly string[]): string[] {
  const known = new Set(registered)
  return [...DISPLAYS, ...registered].filter((name, index, all) => all.indexOf(name) === index && classifyDisplay(name, schema, known) === undefined)
}
