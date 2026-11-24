import type { SettingRow } from '../../infra/repository';

/** One stored value, as the API shows it. `subject` is null for a group with no subject. */
export interface SettingRecord {
  readonly id: string;
  readonly group: string;
  readonly attribute: string;
  readonly subject: string | null;
  readonly level: string;
  readonly unitId: string;
  readonly value: unknown;
  readonly locked: boolean;
  readonly validFrom: string;
  readonly validTo: string | null;
  readonly version: number;
}

export function toRecord(row: SettingRow): SettingRecord {
  return {
    id: row.id,
    group: row.groupKey,
    attribute: row.attributeKey,
    subject: row.subjectKey === '' ? null : row.subjectKey,
    level: row.scopeLevel,
    unitId: row.scopeUnitId,
    value: row.value,
    locked: row.locked,
    validFrom: row.validFrom,
    validTo: row.validTo,
    version: row.version,
  };
}
