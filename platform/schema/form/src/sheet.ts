import {
  DRAFT_07,
  SchemaCompileError,
  LIMITS,
  validateSubmission,
  type CompileOptions,
  type SchemaError,
} from '@loomtiq/schema-core'
import { isRecord, jsonType, plainCopy, readOwn } from './plain.js'

export interface SheetColumn {
  name: string
  label: string
  schema: Record<string, unknown>
  readOnly: boolean
}

export interface SheetIssue {
  row: number
  field: string
  keyword: string
  message: string
  value: string
}

export interface SheetPreview {
  ok: boolean
  /** Empty when `ok` is false. An error applies none of the rows. */
  rows: Record<string, unknown>[]
  errors: SheetIssue[]
}

export interface SheetInput {
  text: string
  delimiter: '\t' | ','
  columns: readonly SheetColumn[]
  itemSchema: Record<string, unknown>
  existingCount: number
  maxItems?: number
  maxBytes?: number
  regExp?: CompileOptions['regExp']
}

/**
 * Parse a spreadsheet paste or CSV in the browser.
 * Byte size is decided before the text is split. A sheet with any error returns no rows.
 * Formula-like text is kept as text and is never evaluated.
 */
export async function previewSheet(input: SheetInput): Promise<SheetPreview> {
  const maxBytes = input.maxBytes ?? LIMITS.maxRecordBytes
  const bytes = utf8Size(input.text)
  if (bytes > maxBytes) return reject('limit', 'Sheet is too large', '')
  const table = parseTable(stripBom(input.text), input.delimiter)
  const cap = Math.min(LIMITS.maxArrayRows, input.maxItems ?? LIMITS.maxArrayRows)
  if (input.existingCount + table.length > cap) return reject('limit', 'Too many rows', '')
  const mapped = mapTable(table, input.columns)
  if (!mapped.ok) return { ok: false, rows: [], errors: mapped.errors }
  if (mapped.rows.length === 0) return { ok: true, rows: [], errors: [] }
  const record = { rows: mapped.rows }
  let server: SchemaError[]
  try {
    server = await validateSubmission({
      dataSchema: sheetSchema(input.itemSchema, cap),
      uiSchema: {},
      record,
      regExp: input.regExp,
      maxRecordBytes: maxBytes,
    })
  } catch (error) {
    const message = error instanceof SchemaCompileError ? error.message : 'This sheet could not be checked'
    return reject('schema', message, '')
  }
  if (server.length > 0) {
    return { ok: false, rows: [], errors: server.map((error) => sheetIssue(error, mapped.raw)) }
  }
  return { ok: true, rows: mapped.rows, errors: [] }
}

function reject(keyword: string, message: string, value: string): SheetPreview {
  return { ok: false, rows: [], errors: [{ row: 0, field: '', keyword, message, value }] }
}

function utf8Size(text: string): number {
  return new TextEncoder().encode(text).length
}

function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
}

function sheetSchema(itemSchema: Record<string, unknown>, maxItems: number): Record<string, unknown> {
  return {
    $schema: DRAFT_07,
    type: 'object',
    additionalProperties: false,
    properties: {
      rows: {
        type: 'array',
        maxItems,
        items: itemSchema,
      },
    },
  }
}

interface MappedSheet {
  ok: true
  rows: Record<string, unknown>[]
  raw: Map<string, string>
}

function mapTable(table: string[][], columns: readonly SheetColumn[]): MappedSheet | { ok: false; errors: SheetIssue[] } {
  if (table.length === 0) return { ok: true, rows: [], raw: new Map() }
  const header = headerMap(table[0] ?? [], columns)
  if (header.kind === 'error') return { ok: false, errors: header.errors }
  const body = header.kind === 'header' ? table.slice(1) : table
  const rows: Record<string, unknown>[] = []
  const raw = new Map<string, string>()
  for (let index = 0; index < body.length; index += 1) {
    const cells = body[index] ?? []
    const entries: [string, unknown][] = []
    const used = new Set<string>()
    if (header.kind === 'header') {
      for (const column of header.columns) {
        const text = cells[column.index] ?? ''
        raw.set(`${index}/${column.column.name}`, text)
        const value = literalCell(text, column.column.schema)
        if (value !== undefined) entries.push([column.column.name, value])
        used.add(column.column.name)
      }
      for (const extra of header.extra) {
        const text = cells[extra.index] ?? ''
        raw.set(`${index}/${extra.name}`, text)
        entries.push([extra.name, text])
      }
    } else {
      columns.forEach((column, columnIndex) => {
        const text = cells[columnIndex] ?? ''
        raw.set(`${index}/${column.name}`, text)
        const value = literalCell(text, column.schema)
        if (value !== undefined) entries.push([column.name, value])
        used.add(column.name)
      })
      if (cells.length > columns.length) {
        const text = cells[columns.length] ?? ''
        return {
          ok: false,
          errors: [
            {
              row: index + 1,
              field: String(columns.length + 1),
              keyword: 'query',
              message: `Column ${columns.length + 1} is not a field`,
              value: text,
            },
          ],
        }
      }
    }
    for (const column of columns) {
      if (used.has(column.name)) continue
      const value = literalCell('', column.schema)
      if (value !== undefined) entries.push([column.name, value])
    }
    rows.push(rowObject(entries))
  }
  return { ok: true, rows, raw }
}

function headerMap(
  cells: string[],
  columns: readonly SheetColumn[],
):
  | { kind: 'positional' }
  | { kind: 'header'; columns: { index: number; column: SheetColumn }[]; extra: { index: number; name: string }[] }
  | { kind: 'error'; errors: SheetIssue[] } {
  const matches = cells.map((cell) => matchColumn(cell, columns))
  if (matches.every((column) => column === undefined)) return { kind: 'positional' }
  const errors: SheetIssue[] = []
  const mapped: { index: number; column: SheetColumn }[] = []
  const extra: { index: number; name: string }[] = []
  const seen = new Set<string>()
  cells.forEach((cell, index) => {
    const column = matches[index]
    if (!column) {
      extra.push({ index, name: cell })
      return
    }
    if (seen.has(column.name)) {
      errors.push({ row: 1, field: cell, keyword: 'query', message: `Column "${cell}" is listed twice`, value: cell })
      return
    }
    seen.add(column.name)
    mapped.push({ index, column })
  })
  if (errors.length > 0) return { kind: 'error', errors }
  return { kind: 'header', columns: mapped, extra }
}

function matchColumn(cell: string, columns: readonly SheetColumn[]): SheetColumn | undefined {
  const key = cell.trim().toLowerCase()
  if (!key) return undefined
  return columns.find((column) => column.name.toLowerCase() === key || column.label.toLowerCase() === key)
}

function rowObject(entries: readonly [string, unknown][]): Record<string, unknown> {
  const row = Object.create(null) as Record<string, unknown>
  for (const [key, value] of entries) {
    Object.defineProperty(row, key, { value, enumerable: true, writable: true, configurable: true })
  }
  return row
}

/**
 * Spreadsheet formulas stay text. A JSON number, including a leading minus, is numeric.
 * A money or decimal field is a string in the schema, so its cell stays text as typed and no
 * digit is rounded or reformatted. The schema pattern then accepts or rejects the value,
 * including `-12.50` and excluding `-1+1`.
 */
export function literalCell(text: string, schema: Record<string, unknown>): unknown {
  if (text === '') {
    if (Object.hasOwn(schema, 'default')) return plainCopy(schema.default)
    return undefined
  }
  if (formulaText(text)) return text
  const type = jsonType(schema)
  if ((type === 'number' || type === 'integer') && isJsonNumber(text)) {
    const value = JSON.parse(text) as number
    if (type === 'integer' && !Number.isInteger(value)) return text
    return value
  }
  if (type === 'boolean') {
    if (text === 'true') return true
    if (text === 'false') return false
  }
  return text
}

function formulaText(text: string): boolean {
  const trimmed = trimStart(text)
  if (trimmed.startsWith('=') || trimmed.startsWith('@')) return true
  if (trimmed.startsWith('+')) return true
  if (trimmed.startsWith('-') && !isJsonNumber(trimEnd(trimmed))) return true
  return false
}

function isJsonNumber(text: string): boolean {
  if (text.length === 0 || text.length > 64) return false
  if (text[0] === ' ' || text[text.length - 1] === ' ') return false
  try {
    const value = JSON.parse(text) as unknown
    return typeof value === 'number' && Number.isFinite(value)
  } catch {
    return false
  }
}

function trimStart(text: string): string {
  let index = 0
  while (index < text.length && (text[index] === ' ' || text[index] === '\t')) index += 1
  return text.slice(index)
}

function trimEnd(text: string): string {
  let end = text.length
  while (end > 0 && (text[end - 1] === ' ' || text[end - 1] === '\t')) end -= 1
  return text.slice(0, end)
}

function sheetIssue(error: SchemaError, raw: Map<string, string>): SheetIssue {
  const parts = error.pointer.split('/').filter((part) => part.length > 0)
  const rowIndex = parts[0] === 'rows' && parts[1] !== undefined ? Number(parts[1]) : Number.NaN
  const field = parts[0] === 'rows' && parts.length >= 3 ? parts.slice(2).join('/') : ''
  const row = Number.isInteger(rowIndex) ? rowIndex + 1 : 0
  const value = Number.isInteger(rowIndex) ? (raw.get(`${rowIndex}/${field}`) ?? '') : ''
  const message = row > 0 ? `Row ${row} ${field}: ${error.message} (${value})` : error.message
  return { row, field, keyword: error.keyword, message, value }
}

/** Linear scan. Quotes escape with a doubled quote. No formula is evaluated. */
export function parseTable(text: string, delimiter: '\t' | ','): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  let index = 0
  const limit = LIMITS.maxArrayRows + 2
  while (index < text.length && rows.length <= limit) {
    const char = text[index] ?? ''
    if (quoted) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          cell += '"'
          index += 2
          continue
        }
        quoted = false
        index += 1
        continue
      }
      cell += char
      index += 1
      continue
    }
    if (char === '"' && cell.length === 0) {
      quoted = true
      index += 1
      continue
    }
    if (char === delimiter) {
      row.push(cell)
      cell = ''
      index += 1
      continue
    }
    if (char === '\n' || char === '\r') {
      if (char === '\r' && text[index + 1] === '\n') index += 1
      row.push(cell)
      cell = ''
      if (!row.every((item) => item === '')) rows.push(row)
      row = []
      index += 1
      continue
    }
    cell += char
    index += 1
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell)
    if (!row.every((item) => item === '')) rows.push(row)
  }
  return rows
}

export function columnSchema(schema: unknown): Record<string, unknown> | undefined {
  if (!isRecord(schema)) return undefined
  const items = readOwn(schema, 'items')
  return isRecord(items) ? items : undefined
}
