import { z } from 'zod';
import type { AuditValue } from '@loomtiq/audit';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import {
  executeCommand,
  hasSqlState,
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type AuditedRow,
  type CommandDefinition,
  type CommandSession,
  type WriteCaller,
  type WriteStamp,
} from '@loomtiq/write';
import {
  insertValue,
  listHistory,
  listRows,
  lockHistory,
  updateValue,
  type SettingRow,
  type ValueKey,
} from '../../infra/repository';
import { checkValue, type GroupDefinition } from '../domain/group';
import { appliesOnSomeDay, lockAbove } from '../domain/resolve';
import { assertInAssignment, chainFor, todayFor, type Chain, type SettingsDeps } from './hierarchy';
import { requireAttribute, requireGroup, subjectKeyOf } from './read';
import { settingRecordSchema, toRecord, valueRow, type SettingRecord } from './record';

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
  commandId: z.uuidv7(),
  value: z.unknown(),
  locked: z.boolean().default(false),
  validFrom: plainDate.optional(),
  subject: z.string().max(100).optional(),
  version: z.number().int().positive().nullable(),
});
export type SetSettingInput = z.infer<typeof setSettingSchema>;

export const clearSettingSchema = z.object({
  commandId: z.uuidv7(),
  endsOn: plainDate.optional(),
  subject: z.string().max(100).optional(),
  version: z.number().int().positive(),
});
export type ClearSettingInput = z.infer<typeof clearSettingSchema>;

export interface WriteTarget {
  readonly group: string;
  readonly attribute: string;
  readonly tenantId: string;
  /** An org unit id, or null for the tenant. */
  readonly unitId: string | null;
}

interface Targeted {
  readonly target: WriteTarget;
}

/** What a save or a clear is for, as the host wires it. */
export interface SettingWrite {
  readonly deps: SettingsDeps;
  /** The permission the write needs, unless the group names its own (`editPermission`). */
  readonly permissionKey: string;
  readonly target: WriteTarget;
}

function invalid(field: string, message: string): WriteError {
  return new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
    fields: [{ field, message }],
  });
}

async function refuseBelowLock(
  tx: AppDatabase,
  key: ValueKey,
  on: { chain: Chain; date: string },
): Promise<void> {
  const scopeUnitIds = on.chain.map((link) => link.unitId);
  const rows = await listRows(tx, key.groupKey, key.subjectKey, scopeUnitIds);
  const mine = rows.filter((row) => row.attributeKey === key.attributeKey).map(valueRow);
  if (lockAbove(on.chain, mine, on.date) !== null) {
    throw invalid(key.attributeKey, settingMessages.locked);
  }
}

/** A stored value is JSON, which is what an audit value holds. */
function asAudit(value: unknown): AuditValue {
  return value as AuditValue;
}

function staleVersion(): WriteError {
  return new WriteError(WriteErrorCode.conflict, writeErrorMessage(WriteErrorCode.conflict));
}

interface ValueHistory {
  /** The rows that apply on some day, the latest start first. */
  readonly rows: readonly SettingRow[];
  /** Above every version this key ever had, so a version read before a change never matches again. */
  readonly nextVersion: number;
}

async function readHistory(tx: AppDatabase, key: ValueKey): Promise<ValueHistory> {
  // Saves of one key take turns. The read is a statement of its own, so it sees what the last one added.
  await lockHistory(tx, key);
  const rows = await listHistory(tx, key);
  return {
    rows: rows.filter(appliesOnSomeDay),
    nextVersion: Math.max(0, ...rows.map((row) => row.version)) + 1,
  };
}

/** True also for a value that only starts after `date`. */
function hasNotEndedBy(row: SettingRow | undefined, date: string): row is SettingRow {
  return row !== undefined && (row.validTo === null || row.validTo > date);
}

/** A null version means the user saw no value, so one that has not ended is news to them. */
function isStale(
  version: number | null,
  latest: SettingRow | undefined,
  validFrom: string,
): boolean {
  if (version === null) {
    return hasNotEndedBy(latest, validFrom);
  }
  return latest?.version !== version;
}

function requirePermission({ deps, permissionKey, target }: SettingWrite): {
  kind: 'catalogue';
  key: string;
} {
  const own = deps.registry.find(target.group)?.editPermission;
  return { kind: 'catalogue', key: own ?? permissionKey };
}

/** The target is part of the payload, so one command id cannot stand for a save at another place. */
function forTarget<Input extends object>(schema: z.ZodType<Input>, target: WriteTarget) {
  return schema.transform((input) => ({ ...input, target }));
}

interface WriteScope {
  readonly group: GroupDefinition;
  readonly key: ValueKey;
  readonly level: string;
  readonly today: string;
  readonly todayChain: Chain;
}

/** The scope a write is for, checked against the caller's assignment. */
async function writeScope(
  session: CommandSession<{ subject?: string | undefined }>,
  { deps, target }: SettingWrite,
): Promise<WriteScope> {
  const { tx, auth, input, stamp } = session;
  const group = requireGroup(deps, target.group);
  const today = await todayFor(tx, deps, target.unitId, stamp.at);
  const todayChain = await chainFor(tx, deps, auth.tenantId, target.unitId, today);
  assertInAssignment(auth, todayChain);
  const link = todayChain[todayChain.length - 1];
  if (!link) {
    throw new Error('The chain is never empty.');
  }
  return {
    group,
    key: {
      groupKey: group.key,
      attributeKey: target.attribute,
      subjectKey: subjectKeyOf(group, input.subject),
      scopeUnitId: link.unitId,
    },
    level: link.level,
    today,
    todayChain,
  };
}

function refuseValue(scope: WriteScope, value: unknown): void {
  const attribute = requireAttribute(scope.group, scope.key.attributeKey);
  if (!attribute.levels.includes(scope.level)) {
    throw invalid('scope', settingMessages.scopeLevel);
  }
  const problem = checkValue(attribute, value);
  if (problem !== null) {
    throw invalid('value', problem);
  }
  const fields = scope.group.refuse?.({
    attribute: scope.key.attributeKey,
    subject: scope.key.subjectKey,
    value,
  });
  if (fields && fields.length > 0) {
    throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
      fields,
    });
  }
}

/** The date the value starts: not in the past, and not below a lock on that date. */
async function startDate(
  session: CommandSession<SetSettingInput>,
  { deps, target }: SettingWrite,
  scope: WriteScope,
): Promise<string> {
  const { tx, auth, input } = session;
  const { key, today, todayChain } = scope;
  const validFrom = input.validFrom ?? today;
  if (validFrom < today) {
    throw invalid('validFrom', settingMessages.past);
  }
  const chain =
    validFrom === today
      ? todayChain
      : await chainFor(tx, deps, auth.tenantId, target.unitId, validFrom);
  await refuseBelowLock(tx, key, { chain, date: validFrom });
  return validFrom;
}

function auditedEnd(row: SettingRow, validTo: string | null): AuditedRow {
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
function auditedValue(row: SettingRow, before: SettingRow | undefined): AuditedRow {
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

interface Outcome {
  readonly row: SettingRow;
  readonly auditedRows: readonly AuditedRow[];
}

async function changeRow(
  tx: AppDatabase,
  row: SettingRow,
  change: { set: Parameters<typeof updateValue>[2]; stamp: WriteStamp },
): Promise<SettingRow> {
  const changed = await updateValue(tx, row, change.set, change.stamp);
  if (!changed) {
    throw staleVersion();
  }
  return changed;
}

/** A value that starts on the same date is replaced in its row. An end planned for it goes. */
async function replaceValue(
  { tx, input, stamp }: CommandSession<SetSettingInput>,
  latest: SettingRow,
  nextVersion: number,
): Promise<Outcome> {
  const row = await changeRow(tx, latest, {
    set: { value: input.value, locked: input.locked, validTo: null },
    stamp: { ...stamp, version: nextVersion },
  });
  return { row, auditedRows: [auditedValue(row, latest)] };
}

/** A new row from `validFrom`. The value that runs until then ends on that date. */
async function startValue(
  { tx, input, stamp }: CommandSession<SetSettingInput>,
  scope: WriteScope,
  start: { validFrom: string; history: ValueHistory },
): Promise<Outcome> {
  const { validFrom, history } = start;
  const [latest] = history.rows;
  const ended = hasNotEndedBy(latest, validFrom) ? latest : undefined;
  if (ended) {
    await changeRow(tx, ended, {
      set: { validTo: validFrom },
      stamp: { ...stamp, version: history.nextVersion },
    });
  }
  const row = await insertValue(
    tx,
    {
      id: uuidv7(),
      ...scope.key,
      scopeLevel: scope.level,
      value: input.value,
      locked: input.locked,
      validFrom,
    },
    // The ended row took the next version, and versions of one key never repeat.
    { ...stamp, version: ended ? history.nextVersion + 1 : history.nextVersion },
  );
  return {
    row,
    auditedRows: [...(ended ? [auditedEnd(ended, validFrom)] : []), auditedValue(row, ended)],
  };
}

/**
 * Set or replace a value at one scope. Runs through `executeCommand`: permission, validation, the
 * receipt and the audit rows. History never changes: a later start ends the running value on that
 * date and adds a new one.
 */
export function setSettingCommand(
  write: SettingWrite,
): CommandDefinition<SetSettingInput & Targeted, SettingRecord> {
  return {
    module: 'settings',
    name: 'set_setting',
    permission: requirePermission(write),
    schema: forTarget(setSettingSchema, write.target),
    commandId: (input) => input.commandId,
    resultSchema: settingRecordSchema,
    handle: async (session) => {
      const { tx, input } = session;
      const scope = await writeScope(session, write);
      refuseValue(scope, input.value);
      const validFrom = await startDate(session, write, scope);
      const history = await readHistory(tx, scope.key);
      const [latest] = history.rows;
      if (latest && validFrom < latest.validFrom) {
        throw invalid('validFrom', settingMessages.beforeLatest);
      }
      if (isStale(input.version, latest, validFrom)) {
        throw staleVersion();
      }
      const { row, auditedRows } =
        latest?.validFrom === validFrom
          ? await replaceValue(session, latest, history.nextVersion)
          : await startValue(session, scope, { validFrom, history });
      return { result: toRecord(row), auditedRows };
    },
  };
}

/**
 * The value that a planned one cut short runs on once the plan is gone, or the default would
 * silently stand in from that date. An end that was there before the plan stays: the plan's own
 * save, and no other, stamped both rows with the same instant.
 */
async function resumeEarlierValue(
  { tx, stamp }: CommandSession<ClearSettingInput>,
  history: ValueHistory,
): Promise<readonly AuditedRow[]> {
  const [planned, earlier] = history.rows;
  if (!planned || !earlier || earlier.updatedAt.getTime() !== planned.createdAt.getTime()) {
    return [];
  }
  await changeRow(tx, earlier, {
    set: { validTo: null },
    stamp: { ...stamp, version: history.nextVersion + 1 },
  });
  return [auditedEnd(earlier, null)];
}

/**
 * End the value at one scope on a date. The row stays as history. Ending a planned value on the
 * date it starts drops the plan, and the value before it runs on.
 */
export function clearSettingCommand(
  write: SettingWrite,
): CommandDefinition<ClearSettingInput & Targeted, SettingRecord> {
  return {
    module: 'settings',
    name: 'clear_setting',
    permission: requirePermission(write),
    schema: forTarget(clearSettingSchema, write.target),
    commandId: (input) => input.commandId,
    resultSchema: settingRecordSchema,
    handle: async (session) => {
      const { tx, input } = session;
      const scope = await writeScope(session, write);
      requireAttribute(scope.group, scope.key.attributeKey);
      const history = await readHistory(tx, scope.key);
      const [latest] = history.rows;
      if (!hasNotEndedBy(latest, scope.today)) {
        throw new WriteError(WriteErrorCode.notFound, settingMessages.nothingToClear);
      }
      const endsOn = input.endsOn ?? scope.today;
      if (endsOn < scope.today) {
        throw invalid('endsOn', settingMessages.past);
      }
      if (endsOn < latest.validFrom) {
        throw invalid('endsOn', settingMessages.beforeLatest);
      }
      if (latest.version !== input.version) {
        throw staleVersion();
      }
      const row = await changeRow(tx, latest, {
        set: { validTo: endsOn },
        stamp: { ...session.stamp, version: history.nextVersion },
      });
      const isPlanDropped = endsOn === latest.validFrom && endsOn > scope.today;
      const resumed = isPlanDropped ? await resumeEarlierValue(session, history) : [];
      return { result: toRecord(row), auditedRows: [auditedEnd(latest, endsOn), ...resumed] };
    },
  };
}

const EXCLUSION_VIOLATION = '23P01';

/** Two saves that saw the same rows can meet at the no-overlap constraint: the second is stale. */
async function refuseOverlap<Result>(write: Promise<Result>): Promise<Result> {
  try {
    return await write;
  } catch (error) {
    throw hasSqlState(error, EXCLUSION_VIOLATION) ? staleVersion() : error;
  }
}

/** Saves a value at one scope. A retry with the same `commandId` returns the first answer. */
export async function setSetting(
  caller: WriteCaller,
  write: SettingWrite,
  body: unknown,
): Promise<SettingRecord> {
  return (await refuseOverlap(executeCommand(caller, setSettingCommand(write), body))).data;
}

/** Ends a value at one scope. A retry with the same `commandId` returns the first answer. */
export async function clearSetting(
  caller: WriteCaller,
  write: SettingWrite,
  body: unknown,
): Promise<SettingRecord> {
  return (await refuseOverlap(executeCommand(caller, clearSettingCommand(write), body))).data;
}
