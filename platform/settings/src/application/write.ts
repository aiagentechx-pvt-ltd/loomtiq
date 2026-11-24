import { z } from 'zod';
import type { AuditValue } from '@loomtiq/audit';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import {
  executeWrite,
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type WriteCaller,
  type WriteCommand,
} from '@loomtiq/write';
import {
  findLatest,
  insertValue,
  listRows,
  updateValue,
  type SettingRow,
} from '../../infra/repository';
import { checkValue } from '../domain/group';
import { lockAbove, type ValueRow } from '../domain/resolve';
import { assertInAssignment, chainFor, todayFor, type Chain, type SettingsDeps } from './hierarchy';
import { requireAttribute, requireGroup, subjectKeyOf } from './read';
import { toRecord, type SettingRecord } from './record';

export const settingMessages = {
  scopeLevel: 'This attribute cannot be set at this level.',
  locked: 'A level above has locked this value.',
  past: 'The date cannot be in the past.',
  beforeLatest: 'The date cannot be before the current value starts.',
  nothingToClear: 'There is no value to clear.',
} as const;

const plainDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(
    (text) =>
      !Number.isNaN(Date.parse(`${text}T00:00:00Z`)) &&
      new Date(`${text}T00:00:00Z`).toISOString().startsWith(text),
  );

export const setSettingSchema = z.object({
  value: z.unknown(),
  locked: z.boolean().default(false),
  validFrom: plainDate.optional(),
  subject: z.string().max(100).optional(),
  version: z.number().int().positive().nullable(),
});
export type SetSettingInput = z.infer<typeof setSettingSchema>;

export const clearSettingSchema = z.object({
  endsOn: plainDate.optional(),
  subject: z.string().max(100).optional(),
  version: z.number().int().positive(),
});
export type ClearSettingInput = z.infer<typeof clearSettingSchema>;

/** The stored row, plus what the write did to its neighbours, for the audit rows. */
export interface SettingWrite extends SettingRow {
  readonly before: { value: unknown; locked: boolean; validTo: string | null } | null;
  readonly ended: { id: string; validTo: string } | null;
  readonly isNew: boolean;
}

export interface WriteTarget {
  readonly group: string;
  readonly attribute: string;
  readonly tenantId: string;
  /** An org unit id, or null for the tenant. */
  readonly unitId: string | null;
}

export interface WriteOptions {
  readonly permissionKey: string;
}

function invalid(field: string, message: string): WriteError {
  return new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
    fields: [{ field, message }],
  });
}

function valueRows(rows: readonly SettingRow[]): ValueRow[] {
  return rows.map((row) => ({
    id: row.id,
    scopeUnitId: row.scopeUnitId,
    scopeLevel: row.scopeLevel,
    value: row.value,
    locked: row.locked,
    validFrom: row.validFrom,
    validTo: row.validTo,
    version: row.version,
  }));
}

async function refuseBelowLock(
  tx: AppDatabase,
  groupKey: string,
  subjectKey: string,
  attributeKey: string,
  chain: Chain,
  at: string,
): Promise<void> {
  const rows = await listRows(
    tx,
    groupKey,
    subjectKey,
    chain.map((link) => link.unitId),
  );
  const mine = valueRows(rows.filter((row) => row.attributeKey === attributeKey));
  if (lockAbove(chain, mine, at) !== null) {
    throw invalid(attributeKey, settingMessages.locked);
  }
}

/** A stored value is JSON, which is what an audit value holds. */
function asAudit(value: unknown): AuditValue {
  return value as AuditValue;
}

function auditable(row: SettingRow) {
  return { value: row.value, locked: row.locked, validTo: row.validTo };
}

/**
 * Set or replace a value at one scope. Runs through `executeWrite`: permission,
 * validation, the version check and the audit rows. History never changes: a later start ends
 * the running value on that date and adds a new one.
 */
export function setSettingCommand(
  deps: SettingsDeps,
  options: WriteOptions,
  target: WriteTarget,
): WriteCommand<SetSettingInput, SettingWrite> {
  return {
    module: 'settings',
    entity: 'setting_value',
    permission: { kind: 'catalogue', key: options.permissionKey },
    schema: setSettingSchema,
    expectedVersion: (input) => input.version,
    load: async (tx, input) => {
      const group = requireGroup(deps, target.group);
      const latest = await findLatest(tx, {
        groupKey: group.key,
        attributeKey: target.attribute,
        subjectKey: subjectKeyOf(group, input.subject),
        scopeUnitId: target.unitId ?? target.tenantId,
      });
      return latest ? { ...latest, before: null, ended: null, isNew: false } : null;
    },
    write: async ({ tx, auth, input, existing, stamp }) => {
      const group = requireGroup(deps, target.group);
      const attribute = requireAttribute(group, target.attribute);
      const subject = subjectKeyOf(group, input.subject);
      const today = await todayFor(tx, deps, target.unitId, stamp.at);
      const todayChain = await chainFor(tx, deps, auth.tenantId, target.unitId, today);
      assertInAssignment(auth, todayChain);
      const level = todayChain[todayChain.length - 1];
      if (!level) {
        throw new Error('The chain is never empty.');
      }
      if (!attribute.levels.includes(level.level)) {
        throw invalid('scope', settingMessages.scopeLevel);
      }
      const problem = checkValue(attribute, input.value);
      if (problem !== null) {
        throw invalid('value', problem);
      }
      const validFrom = input.validFrom ?? today;
      if (validFrom < today) {
        throw invalid('validFrom', settingMessages.past);
      }
      const chain =
        validFrom === today
          ? todayChain
          : await chainFor(tx, deps, auth.tenantId, target.unitId, validFrom);
      await refuseBelowLock(tx, group.key, subject, target.attribute, chain, validFrom);

      const key = {
        groupKey: group.key,
        attributeKey: target.attribute,
        subjectKey: subject,
        scopeUnitId: level.unitId,
      };
      const latest = await findLatest(tx, key);
      const running = latest !== null && (latest.validTo === null || latest.validTo > validFrom);
      if (existing === null ? running : latest?.id !== existing.id) {
        return 'conflict';
      }
      if (latest && validFrom < latest.validFrom) {
        throw invalid('validFrom', settingMessages.beforeLatest);
      }
      if (latest && running && validFrom === latest.validFrom) {
        const changed = await updateValue(
          tx,
          latest,
          { value: input.value, locked: input.locked },
          stamp,
        );
        return changed
          ? { ...changed, before: auditable(latest), ended: null, isNew: false }
          : 'conflict';
      }
      let ended: SettingWrite['ended'] = null;
      if (latest && running) {
        const closed = await updateValue(tx, latest, { validTo: validFrom }, stamp);
        if (!closed) {
          return 'conflict';
        }
        ended = { id: latest.id, validTo: validFrom };
      }
      const created = await insertValue(
        tx,
        {
          id: uuidv7(),
          ...key,
          scopeLevel: level.level,
          value: input.value,
          locked: input.locked,
          validFrom,
        },
        stamp,
      );
      return { ...created, before: null, ended, isNew: true };
    },
    auditedRows: (_session, record) => [
      ...(record.ended
        ? [
            {
              entity: 'setting_value',
              entityId: record.ended.id,
              action: 'update' as const,
              branchId: null,
              fields: [{ field: 'valid_to', before: null, after: record.ended.validTo }],
            },
          ]
        : []),
      {
        entity: 'setting_value',
        entityId: record.id,
        action: record.isNew ? ('insert' as const) : ('update' as const),
        branchId: null,
        fields: [
          {
            field: 'value',
            before: asAudit(record.before?.value ?? null),
            after: asAudit(record.value),
          },
          { field: 'locked', before: record.before?.locked ?? null, after: record.locked },
          { field: 'valid_from', before: null, after: record.validFrom },
        ],
      },
    ],
    toData: (record): SettingRecord => toRecord(record),
  };
}

/** End the value at one scope on a date. The row stays as history. */
export function clearSettingCommand(
  deps: SettingsDeps,
  options: WriteOptions,
  target: WriteTarget,
): WriteCommand<ClearSettingInput, SettingWrite> {
  return {
    module: 'settings',
    entity: 'setting_value',
    permission: { kind: 'catalogue', key: options.permissionKey },
    schema: clearSettingSchema,
    expectedVersion: (input) => input.version,
    load: async (tx, input) => {
      const group = requireGroup(deps, target.group);
      const latest = await findLatest(tx, {
        groupKey: group.key,
        attributeKey: target.attribute,
        subjectKey: subjectKeyOf(group, input.subject),
        scopeUnitId: target.unitId ?? target.tenantId,
      });
      return latest ? { ...latest, before: null, ended: null, isNew: false } : null;
    },
    write: async ({ tx, auth, input, existing, stamp }) => {
      if (!existing) {
        return 'conflict';
      }
      const group = requireGroup(deps, target.group);
      requireAttribute(group, target.attribute);
      const today = await todayFor(tx, deps, target.unitId, stamp.at);
      assertInAssignment(auth, await chainFor(tx, deps, auth.tenantId, target.unitId, today));
      if (existing.validTo !== null && existing.validTo <= today) {
        throw new WriteError(WriteErrorCode.notFound, settingMessages.nothingToClear);
      }
      const endsOn = input.endsOn ?? today;
      if (endsOn < today) {
        throw invalid('endsOn', settingMessages.past);
      }
      if (endsOn < existing.validFrom) {
        throw invalid('endsOn', settingMessages.beforeLatest);
      }
      const changed = await updateValue(tx, existing, { validTo: endsOn }, stamp);
      return changed
        ? { ...changed, before: auditable(existing), ended: null, isNew: false }
        : 'conflict';
    },
    auditedRows: (_session, record) => [
      {
        entity: 'setting_value',
        entityId: record.id,
        action: 'update',
        branchId: null,
        fields: [
          { field: 'valid_to', before: record.before?.validTo ?? null, after: record.validTo },
        ],
      },
    ],
    toData: (record): SettingRecord => toRecord(record),
  };
}

export async function setSetting(
  caller: WriteCaller,
  deps: SettingsDeps,
  options: WriteOptions,
  target: WriteTarget,
  body: unknown,
): Promise<SettingRecord> {
  const result = await executeWrite(caller, setSettingCommand(deps, options, target), body);
  return result.data as SettingRecord;
}

export async function clearSetting(
  caller: WriteCaller,
  deps: SettingsDeps,
  options: WriteOptions,
  target: WriteTarget,
  body: unknown,
): Promise<SettingRecord> {
  const result = await executeWrite(caller, clearSettingCommand(deps, options, target), body);
  return result.data as SettingRecord;
}
