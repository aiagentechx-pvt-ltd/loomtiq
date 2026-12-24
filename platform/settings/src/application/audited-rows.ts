import type { AuditValue } from '@loomtiq/audit';
import type { AuditedRow } from '@loomtiq/write';
import type { SettingRow } from '../../infra/repository';

/** A stored value is JSON, which is what an audit value holds. */
function asAudit(value: unknown): AuditValue {
  return value as AuditValue;
}

/** The date a value ends changed, and nothing else. */
export function auditedEnd(row: SettingRow, validTo: string | null): AuditedRow {
  return {
    entity: 'setting_value',
    entityId: row.id,
    action: 'update',
    outcome: 'updated',
    branchId: null,
    fields: [{ field: 'valid_to', before: row.validTo, after: validTo }],
  };
}

/** `before` is the value this one takes over from, also for a new row, so one entry shows both. */
export function auditedValue(row: SettingRow, before: SettingRow | undefined): AuditedRow {
  const isReplaced = row.id === before?.id;
  return {
    entity: 'setting_value',
    entityId: row.id,
    action: isReplaced ? 'update' : 'insert',
    outcome: isReplaced ? 'updated' : 'created',
    branchId: null,
    fields: [
      { field: 'value', before: asAudit(before?.value ?? null), after: asAudit(row.value) },
      { field: 'locked', before: before?.locked ?? null, after: row.locked },
      { field: 'valid_from', before: before?.validFrom ?? null, after: row.validFrom },
      { field: 'valid_to', before: before?.validTo ?? null, after: row.validTo },
    ],
  };
}
