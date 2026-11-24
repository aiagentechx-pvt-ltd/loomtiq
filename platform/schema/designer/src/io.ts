import { canonicalJson, validateDefinition, type SchemaProblem, type Tier } from '@loomtiq/schema-core'
import { clone, isRecord, readOwn } from './tree.js'
import type { DesignerDoc, GridDesignerDoc } from './types.js'

/** Empty arrays the designer itself may leave at a schema keyword or under `x-loomtiq` / `ui:loomtiq`. */
const DROP_EMPTY = new Set(['required', 'notes', 'computed', 'totals', 'tagRules'])
/** Values under these keywords round-trip exactly, including empty arrays and objects. */
const VALUE_KEYS = new Set(['default', 'const', 'enum', 'examples'])
/** Schema nodes that contain more schema. Combinators are kept even when empty. */
const SCHEMA_WALK = new Set([
  'properties',
  'patternProperties',
  'additionalProperties',
  'items',
  'additionalItems',
  'prefixItems',
  'contains',
  'unevaluatedProperties',
  'unevaluatedItems',
  'allOf',
  'anyOf',
  'oneOf',
  'if',
  'then',
  'else',
  'not',
  'dependentSchemas',
  'dependencies',
  '$defs',
  'definitions',
])
const LMTQ_WALK = new Set(['sections', 'grid', 'columns', 'fields', 'visibleWhen'])

export interface ImportOutcome<T = DesignerDoc> {
  applied: boolean
  doc: T
  tier: Tier
  errors: SchemaProblem[]
  warnings: SchemaProblem[]
}

/** Canonical output. Empty optional arrays the designer owns are omitted. Unknown keys stay. */
export function normalizeDocument(doc: DesignerDoc): DesignerDoc {
  const stripped = stripEmpty(clone(doc)) as DesignerDoc
  const payload = documentPayload(stripped)
  return JSON.parse(canonicalJson(payload)) as DesignerDoc
}

export function documentPayload(doc: DesignerDoc): DesignerDoc {
  const payload: DesignerDoc = { dataSchema: doc.dataSchema, uiSchema: doc.uiSchema }
  if (doc.gridLayouts !== undefined) payload.gridLayouts = doc.gridLayouts
  return payload
}

export function sameDocument(left: DesignerDoc, right: DesignerDoc): boolean {
  return canonicalJson(documentPayload(left)) === canonicalJson(documentPayload(right))
}

/** No-edit saves keep the original object. An edit emits the normalised pair. */
export function emittedDocument(baseline: DesignerDoc, current: DesignerDoc, dirty: boolean): DesignerDoc {
  if (!dirty) return clone(baseline)
  return normalizeDocument(current)
}

export function exportDefinitionJson(doc: DesignerDoc): string {
  return canonicalJson(normalizeDocument(doc))
}

export function exportPair(doc: DesignerDoc): { schemaJson: string; uiSchemaJson: string } {
  const normalised = normalizeDocument(doc)
  return { schemaJson: canonicalJson(normalised.dataSchema), uiSchemaJson: canonicalJson(normalised.uiSchema) }
}

export function importDefinition(current: DesignerDoc, text: string): ImportOutcome {
  const parsed = parseJson(text)
  if (!parsed.ok) return rejected(current, parsed.message)
  return applyParsed(current, parsed.value)
}

export function importPair(current: DesignerDoc, schemaText: string, uiText: string): ImportOutcome {
  const schema = parseJson(schemaText)
  if (!schema.ok) return rejected(current, schema.message)
  const ui = parseJson(uiText)
  if (!ui.ok) return rejected(current, ui.message)
  return applyParsed(current, { dataSchema: schema.value, uiSchema: ui.value })
}

function applyParsed(current: DesignerDoc, value: unknown): ImportOutcome {
  if (!isRecord(value) || !isRecord(value.dataSchema) || !isRecord(value.uiSchema)) {
    return rejected(current, 'Import needs a Data Schema and a UI Schema')
  }
  const doc: DesignerDoc = { dataSchema: value.dataSchema, uiSchema: value.uiSchema }
  if (value.gridLayouts !== undefined) {
    if (!isRecord(value.gridLayouts)) return rejected(current, 'gridLayouts must be an object')
    doc.gridLayouts = value.gridLayouts
  }
  const defined = validateDefinition(doc, { designer: true })
  if (defined.errors.length > 0) {
    return { applied: false, doc: current, tier: defined.tier, errors: defined.errors, warnings: defined.warnings }
  }
  return { applied: true, doc, tier: defined.tier, errors: [], warnings: defined.warnings }
}

function rejected<T>(current: T, message: string): ImportOutcome<T> {
  return {
    applied: false,
    doc: current,
    tier: 'C',
    errors: [{ level: 'error', code: 'IMPORT', pointer: '', message }],
    warnings: [],
  }
}

export interface GridImportOptions {
  virtualColumns?: readonly string[]
  displays?: readonly string[]
}

export function gridDocumentPayload(doc: GridDesignerDoc): GridDesignerDoc {
  return { dataSchema: doc.dataSchema, gridLayout: doc.gridLayout }
}

export function sameGrid(left: GridDesignerDoc, right: GridDesignerDoc): boolean {
  return canonicalJson(gridDocumentPayload(left)) === canonicalJson(gridDocumentPayload(right))
}

export function normalizeGrid(doc: GridDesignerDoc): GridDesignerDoc {
  const stripped = stripGridDocument(clone(doc)) as GridDesignerDoc
  return JSON.parse(canonicalJson(gridDocumentPayload(stripped))) as GridDesignerDoc
}

/** No-edit saves keep the original object. An edit emits the normalised pair. */
export function emittedGrid(baseline: GridDesignerDoc, current: GridDesignerDoc, dirty: boolean): GridDesignerDoc {
  if (!dirty) return clone(baseline)
  return normalizeGrid(current)
}

export function exportGridJson(doc: GridDesignerDoc): string {
  return canonicalJson(normalizeGrid(doc))
}

export function importGrid(current: GridDesignerDoc, text: string, options: GridImportOptions = {}): ImportOutcome<GridDesignerDoc> {
  const parsed = parseJson(text)
  if (!parsed.ok) return rejected(current, parsed.message)
  return applyGrid(current, parsed.value, options)
}

function applyGrid(current: GridDesignerDoc, value: unknown, options: GridImportOptions): ImportOutcome<GridDesignerDoc> {
  if (!isRecord(value) || !isRecord(value.dataSchema) || !isRecord(value.gridLayout)) {
    return rejected(current, 'Import needs a Data Schema and a Grid Layout')
  }
  const doc: GridDesignerDoc = { dataSchema: value.dataSchema, gridLayout: value.gridLayout }
  const defined = validateDefinition(doc, {
    designer: true,
    virtualColumns: options.virtualColumns,
    displays: options.displays,
  })
  if (defined.errors.length > 0) {
    return { applied: false, doc: current, tier: defined.tier, errors: defined.errors, warnings: defined.warnings }
  }
  return { applied: true, doc, tier: defined.tier, errors: [], warnings: defined.warnings }
}

function stripGridDocument(value: unknown): unknown {
  if (!isRecord(value)) return value
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(value)) {
    const child = readOwn(value, key)
    if (key === 'dataSchema') out[key] = stripSchema(child)
    else if (key === 'gridLayout') out[key] = stripGridLayout(child)
    else out[key] = child
  }
  return out
}

function stripGridLayout(value: unknown): unknown {
  if (!isRecord(value)) return value
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(value)) {
    const child = readOwn(value, key)
    if (keptWhole(key)) {
      out[key] = child
      continue
    }
    if (key === 'columns' && Array.isArray(child)) {
      out[key] = child.map((item) => stripColumn(item))
      continue
    }
    if (key === 'card') {
      out[key] = stripShallow(child)
      continue
    }
    if (key === 'defaultSort' && Array.isArray(child) && child.length === 0) continue
    out[key] = child
  }
  return out
}

function stripColumn(value: unknown): unknown {
  if (!isRecord(value)) return value
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(value)) {
    const child = readOwn(value, key)
    if (keptWhole(key)) {
      out[key] = child
      continue
    }
    if (key === 'tagRules' && Array.isArray(child) && child.length === 0) continue
    out[key] = child
  }
  return out
}

/** Copy the value exactly. Host keys, value keywords, and unrecognised keys are not walked. */
function stripShallow(value: unknown): unknown {
  if (!isRecord(value)) return value
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(value)) {
    out[key] = readOwn(value, key)
  }
  return out
}

function keptWhole(key: string): boolean {
  return VALUE_KEYS.has(key) || isHostKey(key) || key === 'ui:options'
}

function parseJson(text: string): { ok: true; value: unknown } | { ok: false; message: string } {
  try {
    return { ok: true, value: JSON.parse(text) as unknown }
  } catch {
    return { ok: false, message: 'Import is not JSON' }
  }
}

function isHostKey(key: string): boolean {
  return key.startsWith('x-') && key !== 'x-loomtiq'
}

/** Copy host extensions, `ui:options`, and unknown keys unchanged. */
function stripEmpty(value: unknown): unknown {
  if (!isRecord(value)) return value
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(value)) {
    const child = readOwn(value, key)
    if (key === 'dataSchema') out[key] = stripSchema(child)
    else if (key === 'uiSchema') out[key] = stripUi(child)
    else out[key] = child
  }
  return out
}

const SCHEMA_MAPS = new Set(['properties', 'patternProperties', '$defs', 'definitions', 'dependentSchemas'])

function stripSchema(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => stripSchema(item))
  if (!isRecord(value)) return value
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(value)) {
    const child = readOwn(value, key)
    if (VALUE_KEYS.has(key) || isHostKey(key)) {
      out[key] = child
      continue
    }
    if (key === 'x-loomtiq') {
      out[key] = stripOwned(child)
      continue
    }
    if (SCHEMA_MAPS.has(key)) {
      out[key] = stripSchemaMap(child)
      continue
    }
    if (SCHEMA_WALK.has(key)) {
      out[key] = stripSchema(child)
      continue
    }
    if (DROP_EMPTY.has(key) && Array.isArray(child) && child.length === 0) continue
    out[key] = child
  }
  return out
}

function stripSchemaMap(value: unknown): unknown {
  if (!isRecord(value)) return value
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(value)) out[key] = stripSchema(readOwn(value, key))
  return out
}

function stripUi(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => stripUi(item))
  if (!isRecord(value)) return value
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(value)) {
    const child = readOwn(value, key)
    if (key === 'ui:options' || isHostKey(key)) {
      out[key] = child
      continue
    }
    if (key === 'ui:loomtiq') {
      out[key] = stripOwned(child)
      continue
    }
    if (key.startsWith('ui:')) {
      out[key] = child
      continue
    }
    out[key] = stripUi(child)
  }
  return out
}

function stripOwned(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => stripOwned(item))
  if (!isRecord(value)) return value
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(value)) {
    const child = readOwn(value, key)
    if (isHostKey(key) || key === 'ui:options' || VALUE_KEYS.has(key)) {
      out[key] = child
      continue
    }
    if (DROP_EMPTY.has(key) && Array.isArray(child) && child.length === 0) continue
    if (LMTQ_WALK.has(key)) {
      out[key] = stripOwned(child)
      continue
    }
    out[key] = child
  }
  return out
}
