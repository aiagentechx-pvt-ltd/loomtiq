import {
  ImportMappingError,
  type Cell,
  type ImportFileSpec,
  type RawTable,
  type RowIssue,
  type TargetField,
} from './types';
import { parseDateCell, parseDecimalCell, type Parsed } from './values';

export interface ColumnMapping {
  /** Header of the source column. */
  source: string;
  /** Name of the target field. */
  target: string;
  /** Source value to target value, for example `{ A: 'active', I: 'inactive' }`. A value with no entry is an error. */
  translations?: Record<string, string>;
}

/** A saved mapping from one source system's file to one target entity. */
export interface MappingDefinition {
  sourceSystem: string;
  entity: string;
  columns: ColumnMapping[];
  /** Target field to value, used when the source cell is blank or the field has no column. */
  defaults?: Record<string, string>;
}

export interface MappedRow {
  rowNumber: number;
  /** Typed values by target field: text, ISO dates and decimal strings. Absent when blank. */
  values: Record<string, string>;
  issues: RowIssue[];
}

const isBlank = (c: Cell): boolean => c === null || (typeof c === 'string' && c.trim() === '');

function coerce(cell: Cell, field: TargetField, spec: ImportFileSpec): Parsed {
  if (field.type === 'date') return parseDateCell(cell, spec);
  if (field.type === 'decimal') return parseDecimalCell(cell, spec, field);
  if (cell instanceof Date) return parseDateCell(cell, spec);
  return { ok: true, value: String(cell).trim() };
}

/** Check a mapping against the file headers and the target fields. Throws `ImportMappingError`. */
export function checkMapping(headers: string[], mapping: MappingDefinition, fields: TargetField[]): void {
  const known = new Set(fields.map((f) => f.name));
  const targets = new Set<string>();
  for (const c of mapping.columns) {
    if (!headers.includes(c.source)) throw new ImportMappingError(`Source column "${c.source}" is not in the file.`);
    if (!known.has(c.target)) throw new ImportMappingError(`Target field "${c.target}" does not exist.`);
    if (targets.has(c.target)) throw new ImportMappingError(`Target field "${c.target}" is mapped twice.`);
    targets.add(c.target);
  }
  for (const name of Object.keys(mapping.defaults ?? {})) {
    if (!known.has(name)) throw new ImportMappingError(`Default given for unknown target field "${name}".`);
  }
}

/**
 * Apply a mapping to every row: blank cells take the default, values are translated, then
 * coerced to the field type using the file's declared formats. Problems become row issues;
 * nothing is guessed.
 */
export function applyMapping(
  table: RawTable,
  mapping: MappingDefinition,
  fields: TargetField[],
  spec: ImportFileSpec,
): MappedRow[] {
  checkMapping(table.headers, mapping, fields);
  const byTarget = new Map(mapping.columns.map((c) => [c.target, c]));
  return table.rows.map((row) => {
    const values: Record<string, string> = {};
    const issues: RowIssue[] = [];
    for (const field of fields) {
      const column = byTarget.get(field.name);
      const label = field.label ?? field.name;
      let cell: Cell = column ? (row.cells[table.headers.indexOf(column.source)] ?? null) : null;
      if (isBlank(cell)) cell = mapping.defaults?.[field.name] ?? null;
      else if (column?.translations) {
        const key = String(cell).trim();
        if (!Object.hasOwn(column.translations, key)) {
          issues.push({
            rowNumber: row.rowNumber,
            field: field.name,
            column: column.source,
            code: 'translation',
            message: `Row ${row.rowNumber}, column "${column.source}": no translation for "${key}".`,
          });
          continue;
        }
        cell = column.translations[key] as string;
      }
      if (isBlank(cell)) {
        if (field.required) {
          issues.push({
            rowNumber: row.rowNumber,
            field: field.name,
            ...(column ? { column: column.source } : {}),
            code: 'required',
            message: `Row ${row.rowNumber}${column ? `, column "${column.source}"` : ''}: ${label} is required.`,
          });
        }
        continue;
      }
      const parsed = coerce(cell, field, spec);
      if (parsed.ok) values[field.name] = parsed.value;
      else {
        issues.push({
          rowNumber: row.rowNumber,
          field: field.name,
          ...(column ? { column: column.source } : {}),
          code: 'invalid',
          message: `Row ${row.rowNumber}${column ? `, column "${column.source}"` : ''}: ${parsed.message}.`,
        });
      }
    }
    return { rowNumber: row.rowNumber, values, issues };
  });
}
