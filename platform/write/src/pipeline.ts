import { z } from 'zod';
import {
  appendAudit,
  listRecordHistory,
  withAuditedTransaction,
  type AuditActor,
  type AuditField,
} from '@loomtiq/audit';
import type { PermissionCatalogue } from '@loomtiq/auth';
import type { AppDatabase } from '@loomtiq/db';
import {
  verifiedAuthOnly,
  type ResolvedScope,
  type ScopeResolver,
  type UntrustedRequestScope,
  type VerifiedAuthContext,
} from '@loomtiq/tenancy';
import { appendAuditedRows } from './audit-rows';
import {
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type ChangedBy,
  type ConflictBody,
  type WhereUsedItem,
} from './envelope';
import { assertAllowed, parseWriteBody } from './guard';
import { type WriteOutcome } from './outcome';
import type { WriteStamp } from './stamp';
import { asRetryableConflict } from './transaction-conflict';
import { isUniqueViolation } from './unique';
import {
  collectWhereUsed,
  whereUsedItems,
  type WhereUsedHit,
  type WhereUsedRegistry,
  type WhereUsedSubjectType,
} from './where-used';

export interface VersionedRecord {
  readonly id: string;
  readonly version: number;
  readonly updatedAt: Date;
  readonly updatedBy: string;
}

export interface Overwrite {
  readonly field: string;
  readonly submitted: AuditField['before'];
  readonly stored: AuditField['after'];
}

export type WritePermission =
  | { readonly kind: 'catalogue'; readonly key: string }
  | { readonly kind: 'authenticated' }
  | {
      readonly kind: 'internal';
      allow(tx: AppDatabase, auth: VerifiedAuthContext): Promise<void>;
    };

export interface WriteSession<TInput, TRecord> {
  readonly tx: AppDatabase;
  readonly auth: VerifiedAuthContext;
  readonly scope: ResolvedScope;
  readonly actor: AuditActor;
  readonly input: TInput;
  readonly existing: TRecord | null;
  readonly stamp: WriteStamp;
  readonly changeSetId: string;
  readonly overwritten: readonly Overwrite[];
  /** Warning lines for this write. Empty when nothing is in use. */
  readonly whereUsed: readonly WhereUsedItem[];
}

export interface AuditedRow {
  readonly entity: string;
  readonly entityId: string;
  readonly action: 'insert' | 'update' | 'delete';
  readonly branchId: string | null;
  readonly fields: readonly AuditField[];
  /** When omitted, the pipeline chooses created, updated, or overwritten. */
  readonly outcome?: Exclude<WriteOutcome, 'conflict'>;
}

export interface WriteCommand<TInput, TRecord extends VersionedRecord> {
  readonly module: string;
  readonly entity: string;
  readonly permission: WritePermission;
  readonly schema: z.ZodType<TInput>;
  /** `null` is a create: the client does not send a version. */
  readonly expectedVersion: (input: TInput) => number | null;
  readonly load: (tx: AppDatabase, input: TInput) => Promise<TRecord | null>;
  readonly rules?: (
    input: TInput,
    scope: ResolvedScope,
  ) => { input: TInput; overwritten: readonly Overwrite[] };
  readonly write: (session: WriteSession<TInput, TRecord>) => Promise<TRecord | 'conflict'>;
  readonly auditedRows: (
    session: WriteSession<TInput, TRecord>,
    record: TRecord,
  ) => readonly AuditedRow[];
  readonly toData: (record: TRecord) => unknown;
  readonly branchId?: (record: TRecord) => string | null;
  readonly uniqueField?: { readonly field: string; readonly message: string };
  /**
   * When set, providers for this subject run after the version check.
   * The subject id is the loaded row, not a client field.
   */
  readonly whereUsed?: WhereUsedSubjectType;
}

export interface WriteCaller {
  readonly db: AppDatabase;
  readonly catalogue: PermissionCatalogue;
  readonly resolver: ScopeResolver;
  readonly auth: VerifiedAuthContext;
  readonly granted: ReadonlySet<string>;
  readonly scope: ResolvedScope | null;
  readonly actor: AuditActor;
  readonly request?: UntrustedRequestScope;
  /** Required when the command sets `whereUsed`. Absent means the command must not opt in. */
  readonly whereUsed?: WhereUsedRegistry;
}

/**
 * A resolver that returns a scope found before the transaction opened, so that no
 * pool connection is asked for while another is held. The scope always comes from
 * the write's own `auth`, never from `caller.scope`.
 */
export function fixedScopeResolver(scope: ResolvedScope): ScopeResolver {
  return { resolve: () => Promise.resolve(scope) };
}

type WriteTxOk = {
  readonly type: 'ok';
  readonly whereUsed: readonly WhereUsedItem[];
} & Record<'data', unknown>;
type WriteTxResult = WriteTxOk | { readonly type: 'conflict'; readonly error: WriteError };

/**
 * One transaction: permission, zod, session scope, module rules, version
 * check, where-used, write, audit. A rejected conflict is audited and then
 * committed. The error is thrown after that commit so the audit row stays.
 * A where-used block throws inside the transaction and rolls back.
 */
export async function executeWrite<TInput, TRecord extends VersionedRecord>(
  caller: WriteCaller,
  command: WriteCommand<TInput, TRecord>,
  body: unknown,
): Promise<{ data: unknown; whereUsed?: readonly WhereUsedItem[] }> {
  const auth = verifiedAuthOnly(caller.auth, caller.request);
  const scope = await caller.resolver.resolve(auth);
  const result = await withAuditedTransaction(
    caller.db,
    auth,
    fixedScopeResolver(scope),
    caller.actor,
    (tx, changeSetId) => applyWrite({ tx, changeSetId, caller, command, body, auth, scope }),
    caller.request,
  ).catch((error: unknown) => {
    throw asRetryableConflict(error);
  });
  if (result.type === 'conflict') {
    throw result.error;
  }
  if (result.whereUsed.length > 0) {
    return { data: result.data, whereUsed: result.whereUsed };
  }
  return { data: result.data };
}

async function applyWrite<TInput, TRecord extends VersionedRecord>(input: {
  tx: AppDatabase;
  changeSetId: string;
  caller: WriteCaller;
  command: WriteCommand<TInput, TRecord>;
  body: unknown;
  auth: VerifiedAuthContext;
  scope: ResolvedScope;
}): Promise<WriteTxResult> {
  const { tx, changeSetId, caller, command, body, auth, scope } = input;
  await assertAllowed({ caller, permission: command.permission, tx, auth, scope });
  const parsed = parseWriteBody(command.schema, body);
  const ruled = command.rules ? command.rules(parsed, scope) : { input: parsed, overwritten: [] };
  const expected = command.expectedVersion(ruled.input);
  const existing = expected === null ? null : await command.load(tx, ruled.input);
  if (expected !== null && !existing) {
    throw new WriteError(WriteErrorCode.notFound, writeErrorMessage(WriteErrorCode.notFound));
  }
  if (existing && expected !== null && existing.version !== expected) {
    return rejectConflict({ tx, command, latest: existing, expected, branchIds: scope.branchIds });
  }
  const whereUsed = await enforceWhereUsed({ caller, command, tx, existing });
  const session = writeSession({ tx, auth, scope, caller, changeSetId, ruled, existing, whereUsed, expected });
  const written = await runCommandWrite(command, session);
  if (written === 'conflict') {
    const latest = await command.load(tx, ruled.input);
    if (!latest) {
      throw new WriteError(WriteErrorCode.notFound, writeErrorMessage(WriteErrorCode.notFound));
    }
    return rejectConflict({
      tx,
      command,
      latest,
      expected: expected ?? latest.version,
      branchIds: scope.branchIds,
    });
  }
  await appendAuditedRows(tx, {
    module: command.module,
    rows: command.auditedRows(session, written),
    extras: {
      existing: session.existing !== null,
      overwritten: session.overwritten,
      whereUsed,
    },
  });
  return { type: 'ok', ['data']: command.toData(written), whereUsed: session.whereUsed };
}

function writeSession<TInput, TRecord>(input: {
  tx: AppDatabase;
  auth: VerifiedAuthContext;
  scope: ResolvedScope;
  caller: WriteCaller;
  changeSetId: string;
  ruled: { input: TInput; overwritten: readonly Overwrite[] };
  existing: TRecord | null;
  whereUsed: readonly WhereUsedHit[];
  expected: number | null;
}): WriteSession<TInput, TRecord> {
  return {
    tx: input.tx,
    auth: input.auth,
    scope: input.scope,
    actor: input.caller.actor,
    input: input.ruled.input,
    existing: input.existing,
    stamp: {
      tenantId: input.auth.tenantId,
      actorId: input.caller.actor.id,
      at: new Date(),
      version: input.expected === null ? 1 : input.expected + 1,
    },
    changeSetId: input.changeSetId,
    overwritten: input.ruled.overwritten,
    whereUsed: whereUsedItems(input.whereUsed),
  };
}

async function runCommandWrite<TInput, TRecord extends VersionedRecord>(
  command: WriteCommand<TInput, TRecord>,
  session: WriteSession<TInput, TRecord>,
): Promise<TRecord | 'conflict'> {
  try {
    return await command.write(session);
  } catch (error) {
    if (command.uniqueField && isUniqueViolation(error)) {
      throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
        fields: [{ field: command.uniqueField.field, message: command.uniqueField.message }],
      });
    }
    throw error;
  }
}

async function enforceWhereUsed<TInput, TRecord extends VersionedRecord>(input: {
  caller: WriteCaller;
  command: WriteCommand<TInput, TRecord>;
  tx: AppDatabase;
  existing: TRecord | null;
}): Promise<readonly WhereUsedHit[]> {
  const { caller, command, tx, existing } = input;
  if (!command.whereUsed) {
    return [];
  }
  if (!caller.whereUsed) {
    throw new Error(
      `Write command ${command.module}.${command.entity} sets whereUsed and the caller has no registry.`,
    );
  }
  if (!existing) {
    throw new Error(
      `Write command ${command.module}.${command.entity} sets whereUsed before a record is loaded.`,
    );
  }
  const hits = await collectWhereUsed(tx, caller.whereUsed, {
    module: command.whereUsed.module,
    entity: command.whereUsed.entity,
    id: existing.id,
  });
  if (hits.some((hit) => hit.severity === 'block')) {
    throw new WriteError(WriteErrorCode.inUse, writeErrorMessage(WriteErrorCode.inUse), {
      whereUsed: whereUsedItems(hits),
    });
  }
  return hits;
}

async function rejectConflict<TInput, TRecord extends VersionedRecord>(input: {
  tx: AppDatabase;
  command: WriteCommand<TInput, TRecord>;
  latest: TRecord;
  expected: number;
  branchIds: readonly string[];
}): Promise<{ type: 'conflict'; error: WriteError }> {
  const { tx, command, latest, expected, branchIds } = input;
  const changedBy = await previousChanger({ tx, command, latest, branchIds });
  await appendAudit(tx, {
    module: command.module,
    entity: command.entity,
    entityId: latest.id,
    action: 'update',
    branchId: command.branchId?.(latest) ?? null,
    fields: [
      { field: 'write_outcome', after: 'conflict' },
      { field: 'expected_version', after: expected },
      { field: 'actual_version', after: latest.version },
    ],
  });
  const conflict: ConflictBody = {
    version: latest.version,
    changedBy,
    changedAt: latest.updatedAt.toISOString(),
    server: command.toData(latest),
  };
  return {
    type: 'conflict',
    error: new WriteError(WriteErrorCode.conflict, writeErrorMessage(WriteErrorCode.conflict), {
      conflict,
    }),
  };
}

async function previousChanger<TInput, TRecord extends VersionedRecord>(input: {
  tx: AppDatabase;
  command: WriteCommand<TInput, TRecord>;
  latest: TRecord;
  branchIds: readonly string[];
}): Promise<ChangedBy> {
  const { tx, command, latest, branchIds } = input;
  const page = await listRecordHistory(
    tx,
    { module: command.module, entity: command.entity, entityId: latest.id, limit: 50 },
    branchIds,
  );
  const conflicts = new Set(
    page.items
      .filter((item) => item.fieldName === 'write_outcome' && item.after === 'conflict')
      .map((item) => item.changeSetId),
  );
  const prior = page.items.find((item) => !conflicts.has(item.changeSetId));
  if (!prior) {
    return { type: 'user', displayName: latest.updatedBy };
  }
  return {
    type: prior.actorType === 'integrator' ? 'integration' : prior.actorType,
    displayName: prior.actorLabel,
  };
}
