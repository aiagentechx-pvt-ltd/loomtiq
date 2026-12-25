import type { AuditedRow } from '@loomtiq/write';

export type AuditedValues = Readonly<Record<string, string | number | boolean | null>>;

/** What a row is about. A recipe belongs to no branch. */
export interface AuditedRecord {
  readonly entity: string;
  readonly entityId: string;
  readonly branchId: string | null;
}

/** The audit row of a record that was inserted or deleted, with every field. */
export function auditedInsertOrDelete(
  { action, ...record }: AuditedRecord & { readonly action: 'insert' | 'delete' },
  values: AuditedValues,
): AuditedRow {
  const fields = Object.entries(values).map(([field, value]) =>
    action === 'insert' ? { field, after: value } : { field, before: value },
  );
  return { ...record, action, fields, outcome: action === 'insert' ? 'created' : 'updated' };
}

/** The audit row of a record that was changed, with every field before and after. */
export function auditedUpdate(
  record: AuditedRecord,
  before: AuditedValues,
  after: AuditedValues,
): AuditedRow {
  const fields = Object.entries(after).map(([field, value]) => ({
    field,
    before: before[field] ?? null,
    after: value,
  }));
  return { ...record, action: 'update', fields, outcome: 'updated' };
}
