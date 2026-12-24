import { z } from 'zod';
import type { SettingRow } from '../../infra/repository';
import type { ValueRow } from '../domain/resolve';

/** One stored value, as the API shows it. `subject` is null for a group with no subject. */
export const settingRecordSchema = z.object({
  id: z.string(),
  group: z.string(),
  attribute: z.string(),
  subject: z.string().nullable(),
  level: z.string(),
  unitId: z.string(),
  value: z.unknown(),
  locked: z.boolean(),
  validFrom: z.string(),
  validTo: z.string().nullable(),
  version: z.number().int(),
});
export type SettingRecord = Readonly<z.infer<typeof settingRecordSchema>>;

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

/** The part of a stored row the resolver reads. */
export function valueRow(row: SettingRow): ValueRow {
  return {
    id: row.id,
    scopeUnitId: row.scopeUnitId,
    scopeLevel: row.scopeLevel,
    value: row.value,
    locked: row.locked,
    validFrom: row.validFrom,
    validTo: row.validTo,
    version: row.version,
  };
}
