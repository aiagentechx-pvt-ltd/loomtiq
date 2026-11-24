import {
  DISPLAYS,
  LMTQ_WIDGETS,
  RJSF_WIDGETS,
  validateDefinition,
  type SchemaProblem,
} from '@loomtiq/schema-core'
import { extensionNameIssue } from './names.js'
import { isRecord, readOwn } from './tree.js'
import { BUILTIN_FIELD_TYPES, type DesignerDoc, type DesignerState, type GridDesignerDoc, type VirtualColumn } from './types.js'

export interface ExtensionRegistration {
  name: string
  kind: 'widget' | 'display' | 'palette'
}

export interface AssessOptions {
  widgets?: readonly string[]
  displays?: readonly string[]
  extensions?: readonly ExtensionRegistration[]
  audience?: 'public' | 'internal'
  /** Host-side verification notes keyed by JSON pointer. Not stored in the document. */
  verificationNotes?: Readonly<Record<string, string>>
  dirty: boolean
  namePatternError?: string
}

const WIDGET_BUILTINS = new Set<string>([...Object.values(RJSF_WIDGETS).flat(), ...LMTQ_WIDGETS])
const DISPLAY_BUILTINS = new Set<string>(DISPLAYS)
const PALETTE_BUILTINS = new Set<string>(BUILTIN_FIELD_TYPES)

export function assessDocument(doc: DesignerDoc, options: AssessOptions): DesignerState {
  const defined = validateDefinition(
    { dataSchema: doc.dataSchema, uiSchema: doc.uiSchema, ...(doc.gridLayouts ? { gridLayouts: doc.gridLayouts } : {}) },
    { designer: true, widgets: options.widgets, displays: options.displays },
  )
  return stateFrom(defined, options, doc)
}

export function assessGrid(doc: GridDesignerDoc, options: AssessOptions & { virtualColumns?: readonly VirtualColumn[] }): DesignerState {
  const registered = (options.virtualColumns ?? []).filter((column) => virtualIdOk(column.id)).map((column) => column.id)
  const defined = validateDefinition(
    { dataSchema: doc.dataSchema, gridLayout: doc.gridLayout },
    { designer: true, widgets: options.widgets, displays: options.displays, virtualColumns: registered },
  )
  const virtualProblems = (options.virtualColumns ?? []).flatMap((column) => {
    if (virtualIdOk(column.id)) return []
    const message =
      column.id === '$select' || column.id === '$actions'
        ? `${column.id} is built in and is not a host virtual column`
        : `Virtual column "${column.id}" must start with $ and use a plain name`
    return [{ level: 'error' as const, code: 'VIRTUAL_COLUMN', pointer: column.id, message }]
  })
  return stateFrom(defined, options, doc, virtualProblems)
}

function stateFrom(
  defined: { errors: SchemaProblem[]; warnings: SchemaProblem[]; tier: DesignerState['tier'] },
  options: AssessOptions,
  doc: { dataSchema: Record<string, unknown> },
  more: SchemaProblem[] = [],
): DesignerState {
  const extra = [
    ...audienceWarnings(doc, options.audience, options.verificationNotes),
    ...extensionProblems(options.extensions ?? []),
    ...more,
    ...(options.namePatternError
      ? [{ level: 'error' as const, code: 'NAME_PATTERN', pointer: '', message: options.namePatternError }]
      : []),
  ]
  const errors = [...defined.errors, ...extra.filter((item) => item.level === 'error')]
  const warnings = [...defined.warnings, ...extra.filter((item) => item.level === 'warning')]
  return { valid: errors.length === 0, errors, warnings, dirty: options.dirty, tier: defined.tier }
}

const VIRTUAL_ID = /^\$[A-Za-z][A-Za-z0-9]{0,40}$/
const VIRTUAL_UNSAFE = new Set(['__proto__', 'constructor', 'prototype'])

function virtualIdOk(id: string): boolean {
  if (id === '$select' || id === '$actions') return false
  const name = id.slice(1)
  return VIRTUAL_ID.test(id) && !VIRTUAL_UNSAFE.has(name)
}

function extensionProblems(extensions: readonly ExtensionRegistration[]): SchemaProblem[] {
  const problems: SchemaProblem[] = []
  for (const extension of extensions) {
    const builtins = extension.kind === 'display' ? DISPLAY_BUILTINS : extension.kind === 'palette' ? PALETTE_BUILTINS : WIDGET_BUILTINS
    const issue = extensionNameIssue(extension.name, builtins)
    if (!issue) continue
    problems.push({ level: 'error', code: 'EXTENSION_NAME', pointer: '', message: issue })
  }
  return problems
}

export function audienceWarnings(
  doc: { dataSchema: Record<string, unknown> },
  audience: 'public' | 'internal' | undefined,
  notes?: Readonly<Record<string, string>>,
): SchemaProblem[] {
  if (audience !== 'public') return []
  const warnings: SchemaProblem[] = []
  walkSchema(doc.dataSchema, '', warnings, notes)
  return warnings
}

function walkSchema(schema: unknown, pointer: string, warnings: SchemaProblem[], notes: Readonly<Record<string, string>> | undefined): void {
  if (!isRecord(schema)) return
  if (schema.format === 'email' && noteMissing(notes, pointer)) {
    warnings.push({
      level: 'warning',
      code: 'PUBLIC_EMAIL',
      pointer,
      message: 'A public form has an email field and no host-side verification note',
    })
  }
  if (isRecord(schema['x-loomtiq']) && isRecord(schema['x-loomtiq'].lookup)) {
    warnings.push({
      level: 'warning',
      code: 'PUBLIC_LOOKUP',
      pointer,
      message: 'A public form contains a lookup field',
    })
  }
  const items = schema.items
  if (schema.type === 'array' && isRecord(items) && (items.type === 'object' || isRecord(items.properties))) {
    const max = schema.maxItems
    if (typeof max !== 'number' || max > 200) {
      warnings.push({
        level: 'warning',
        code: 'PUBLIC_ROWS',
        pointer,
        message: 'A public line-item grid allows more than 200 rows',
      })
    }
  }
  if (isRecord(schema.properties)) {
    for (const key of Object.keys(schema.properties)) walkSchema(readOwn(schema.properties, key), join(pointer, key), warnings, notes)
  }
  if (isRecord(schema.items)) walkSchema(schema.items, `${pointer}/*`, warnings, notes)
}

function noteMissing(notes: Readonly<Record<string, string>> | undefined, pointer: string): boolean {
  if (!notes || !Object.hasOwn(notes, pointer)) return true
  const note = notes[pointer]
  return note === undefined || note.trim() === ''
}

function join(pointer: string, key: string): string {
  return `${pointer}/${key}`
}
