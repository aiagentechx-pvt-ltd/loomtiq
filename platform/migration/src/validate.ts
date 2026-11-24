import type { z } from 'zod';
import { applyMapping, type MappingDefinition } from './mapping';
import type { ImportJobRepository, ImportRowRepository, ReferenceLookup, StagedRow } from './ports';
import type { ImportFileSpec, RawTable, RowIssue, TargetField } from './types';

export interface ReferenceRule {
  /** Target field holding the key of the referenced record. Blank values are skipped (use `required` for those). */
  field: string;
  /** Entity the key must exist in, as the lookup port names it. */
  entity: string;
}

export interface ValidationSpec {
  /** The same schema the screen uses; its output is what gets committed. */
  schema: z.ZodType;
  /** Legacy key of a row. Rows sharing a key are duplicates, and the key goes to the crosswalk. */
  keyOf?: (values: Record<string, unknown>) => string | undefined;
  references?: ReferenceRule[];
}

export interface ValidateInput {
  tenantId: string;
  table: RawTable;
  mapping: MappingDefinition;
  fields: TargetField[];
  fileSpec: ImportFileSpec;
  validation: ValidationSpec;
}

export interface DryRunReport {
  totalRows: number;
  validRows: number;
  invalidRows: number;
  issues: RowIssue[];
  errorsByRow: Record<number, RowIssue[]>;
  errorsByField: Record<string, number>;
  duplicates: { key: string; rowNumbers: number[] }[];
  missingReferences: { rowNumber: number; field: string; entity: string; key: string }[];
}

/**
 * Map and validate every row. Nothing is written anywhere: the result is a report and the
 * rows as they would be staged. `lookup` is only needed when `validation.references` is set.
 */
export async function validateImport(
  input: ValidateInput,
  lookup?: ReferenceLookup,
): Promise<{ report: DryRunReport; rows: StagedRow[] }> {
  const { tenantId, validation } = input;
  const mapped = applyMapping(input.table, input.mapping, input.fields, input.fileSpec);
  const rows: StagedRow[] = mapped.map((m) => {
    const issues = [...m.issues];
    let values: Record<string, unknown> = m.values;
    if (issues.length === 0) {
      const result = validation.schema.safeParse(m.values);
      if (result.success) values = result.data as Record<string, unknown>;
      else {
        for (const i of result.error.issues) {
          const field = String(i.path[0] ?? '*');
          issues.push({ rowNumber: m.rowNumber, field, code: 'schema', message: `Row ${m.rowNumber}, ${field}: ${i.message}.` });
        }
      }
    }
    const legacyKey = validation.keyOf?.(values);
    return { rowNumber: m.rowNumber, status: 'valid', values, issues, ...(legacyKey ? { legacyKey } : {}) };
  });

  const firstSeen = new Map<string, number>();
  const duplicateRows = new Map<string, number[]>();
  for (const row of rows) {
    if (!row.legacyKey) continue;
    const first = firstSeen.get(row.legacyKey);
    if (first === undefined) firstSeen.set(row.legacyKey, row.rowNumber);
    else {
      duplicateRows.set(row.legacyKey, [...(duplicateRows.get(row.legacyKey) ?? [first]), row.rowNumber]);
      row.issues.push({
        rowNumber: row.rowNumber,
        field: '*',
        code: 'duplicate',
        message: `Row ${row.rowNumber}: key "${row.legacyKey}" already appears on row ${first}.`,
      });
    }
  }

  const missingReferences: DryRunReport['missingReferences'] = [];
  for (const rule of validation.references ?? []) {
    if (!lookup) throw new Error('A reference lookup is required when validation.references is set.');
    const wanted = rows
      .filter((r) => r.values[rule.field] !== undefined && r.values[rule.field] !== '')
      .map((r) => ({ row: r, key: String(r.values[rule.field]) }));
    const found = await lookup.findExisting(tenantId, rule.entity, [...new Set(wanted.map((w) => w.key))]);
    for (const { row, key } of wanted) {
      if (found.has(key)) continue;
      missingReferences.push({ rowNumber: row.rowNumber, field: rule.field, entity: rule.entity, key });
      row.issues.push({
        rowNumber: row.rowNumber,
        field: rule.field,
        code: 'reference',
        message: `Row ${row.rowNumber}, ${rule.field}: ${rule.entity} "${key}" does not exist.`,
      });
    }
  }

  const issues = rows.flatMap((r) => r.issues);
  const errorsByRow: Record<number, RowIssue[]> = {};
  const errorsByField: Record<string, number> = {};
  for (const i of issues) {
    (errorsByRow[i.rowNumber] ??= []).push(i);
    errorsByField[i.field] = (errorsByField[i.field] ?? 0) + 1;
  }
  for (const r of rows) if (r.issues.length > 0) r.status = 'invalid';
  const invalidRows = rows.filter((r) => r.status === 'invalid').length;
  return {
    report: {
      totalRows: rows.length,
      validRows: rows.length - invalidRows,
      invalidRows,
      issues,
      errorsByRow,
      errorsByField,
      duplicates: [...duplicateRows].map(([key, rowNumbers]) => ({ key, rowNumbers })),
      missingReferences,
    },
    rows,
  };
}

export interface StageInput extends ValidateInput {
  jobId: string;
  entity: string;
  sourceSystem: string;
  fileName: string;
  now?: () => Date;
}

/** Validate, then store the rows in the toolkit's own staging area and register the job. Target tables are not touched. */
export async function stageImport(
  deps: { jobs: ImportJobRepository; rows: ImportRowRepository; lookup?: ReferenceLookup },
  input: StageInput,
): Promise<DryRunReport> {
  const { report, rows } = await validateImport(input, deps.lookup);
  await deps.jobs.create(input.tenantId, {
    id: input.jobId,
    tenantId: input.tenantId,
    entity: input.entity,
    sourceSystem: input.sourceSystem,
    fileName: input.fileName,
    fileSpec: input.fileSpec,
    fields: input.fields,
    status: 'staged',
    createdAt: (input.now?.() ?? new Date()).toISOString(),
  });
  await deps.rows.putRows(input.tenantId, input.jobId, rows);
  await deps.jobs.update(input.tenantId, input.jobId, { status: 'validated' });
  return report;
}
