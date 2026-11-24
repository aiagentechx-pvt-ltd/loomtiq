import { z } from 'zod';
import {
  appendAudit,
  listRecordHistory,
  withAuditedTransaction,
  type AuditActor,
  type AuditField,
} from '@loomtiq/audit';
import type { AppDatabase } from '@loomtiq/db';
import {
  verifiedAuthOnly,
  type ResolvedScope,
  type ScopeResolver,
  type UntrustedRequestScope,
  type VerifiedAuthContext,
} from '@loomtiq/tenancy';
import {
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type ChangedBy,
  type ConflictBody,
  type WhereUsedItem,
} from './envelope';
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
  const result = await withAuditedTransaction(
    caller.db,
    auth,
    caller.resolver,
    caller.actor,
    caller.request,
  );
  if (result.type === 'conflict') {
    throw result.error;
  }
  if (result.whereUsed.length > 0) {
    return { data: result.data, whereUsed: result.whereUsed };
  }
  return { data: result.data };
}

  }
  }
  }
  });
}

  command: WriteCommand<TInput, TRecord>,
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
