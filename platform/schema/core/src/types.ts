import type { SchemaError, SchemaProblem } from './problem.js'

export type { SchemaError, SchemaProblem } from './problem.js'

export type Tier = 'A' | 'B' | 'C'

export interface TierFinding {
  tier: 'B' | 'C'
  pointer: string
  keyword: string
  message: string
}

export interface DefinitionResult {
  errors: SchemaProblem[]
  warnings: SchemaProblem[]
  tier: Tier
  tierFindings: TierFinding[]
}

export interface ConsistencyOptions {
  /** Unknown widget, field, and display names are errors while designing and warnings while rendering. */
  designer?: boolean
  widgets?: readonly string[]
  displays?: readonly string[]
  fields?: readonly string[]
  /** Virtual column pointers, including the `$` prefix (`$age`). `$select` and `$actions` are always known. */
  virtualColumns?: readonly string[]
  /** Host format names registered for this check. */
  formats?: readonly string[]
}

export interface CompileOptions {
  formats?: Readonly<Record<string, RegExp>>
  maxRecordBytes?: number
  /**
   * `ajv` compiles a validator. `interpreter` is the eval-free browser engine.
   * An unknown name is an error. `interpreter` never falls through to Ajv.
   */
  engine?: 'ajv' | 'interpreter'
  /** Host linear-time regex engine, passed to Ajv as `code.regExp` (S-5). */
  regExp?: (pattern: string, flags: string) => RegExp
}

export interface CompiledValidator {
  readonly hash: string
  /** Always runs the record guards (S-6, S-7). Hosts cannot turn them off. */
  validate(record: unknown): SchemaError[]
}

export interface CheckEditsInput {
  dataSchema: unknown
  uiSchema: unknown
  before?: unknown
  after: unknown
}

export interface ValidateSubmissionInput {
  dataSchema: unknown
  uiSchema: unknown
  record: unknown
  resolver?: SchemaLookupResolver
  formats?: Readonly<Record<string, RegExp>>
  maxRecordBytes?: number
  /** Host linear-time regex engine, passed through to compileDataSchema (S-5). */
  regExp?: (pattern: string, flags: string) => RegExp
  /** `interpreter` in a strict-CSP browser. The server keeps the default Ajv engine. */
  engine?: 'ajv' | 'interpreter'
  consistency?: ConsistencyOptions
  /** Source id to the label shown for lookupAccess. */
  sourceLabels?: Record<string, string>
}

export type LookupKey = string | number

export interface DataSourceColumn {
  name: string
  label?: string
  key?: boolean
  searchable?: boolean
  type: 'string' | 'number' | 'integer' | 'boolean' | 'date' | 'datetime'
}

export interface LookupFilter {
  column: string
  op: 'eq'
  value: string | number | boolean
}

export interface LookupPaging {
  limit: 10 | 25 | 50
  cursor?: string
}

export interface LookupRow {
  key: LookupKey
  values: Record<string, unknown>
}

export interface LookupPage {
  rows: LookupRow[]
  nextCursor?: string
  minQueryLength?: number
}

export interface SchemaDataSource {
  id: string
  label: string
  description?: string
  /**
   * Shortest query `search` will accept. Default 1.
   * The spec also returns this on `LookupPage`; the widget needs it before the first call.
   */
  minQueryLength?: number
  listColumns(opts?: { signal?: AbortSignal }): Promise<DataSourceColumn[]>
  search(
    query: string,
    filters: LookupFilter[],
    paging: LookupPaging,
    opts?: { columns?: string[]; signal?: AbortSignal },
  ): Promise<LookupPage>
  getByKey(
    keys: LookupKey[],
    opts: { valueColumn: string; columns?: string[]; signal?: AbortSignal },
  ): Promise<LookupRow[]>
}

export interface SchemaLookupResolver {
  existing(
    sourceId: string,
    valueColumn: string,
    keys: LookupKey[],
    filters: LookupFilter[],
  ): Promise<{ found: Set<string>; denied?: boolean; label?: string }>
}

export interface ValidateLookupsInput {
  dataSchema: unknown
  record: unknown
  resolver: SchemaLookupResolver
  sourceLabels?: Record<string, string>
}
