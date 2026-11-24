import type { AppDatabase } from '@loomtiq/db';
import { auditEntry } from '../../infra/schema';
import { fieldsToStore } from '../domain/changes';
import { type AuditAction } from '../domain/constants';
import { AuditInputError } from '../domain/errors';
import { assertEntityName, assertModuleName, assertUuid, type AuditField } from '../domain/values';
import { toJsonb } from '../jsonb';
import { readOpenAuditSession } from './session-state';

export interface AuditChange {
  readonly module: string;
  readonly entity: string;
  readonly entityId: string;
  readonly action: AuditAction;
  /** The record's branch. Null for a tenant-level master. */
  readonly branchId: string | null;
  readonly fields: readonly AuditField[];
}

export async function appendAudit(tx: AppDatabase, change: AuditChange): Promise<void> {
  assertModuleName(change.module);
  assertEntityName(change.entity, 'entity');
  assertUuid(change.entityId, 'entityId');
  if (change.branchId !== null) {
    assertUuid(change.branchId, 'branchId');
  }
  const stored = fieldsToStore(change.action, change.fields);
  const session = await readOpenAuditSession(tx);
  if (
    change.branchId !== null &&
    session.branchIds.length > 0 &&
    !session.branchIds.includes(change.branchId)
  ) {
    throw new AuditInputError('branchId is outside the session branch list.');
  }
  if (stored.length === 0) {
    return;
  }
  await tx.insert(auditEntry).values(
    stored.map((field) => ({
      tenantId: session.tenantId,
      changeSetId: session.changeSetId,
      actorType: session.actorType,
      actorId: session.actorId,
      actorLabel: session.actorLabel,
      branchId: change.branchId,
      moduleName: change.module,
      entity: change.entity,
      entityId: change.entityId,
      action: change.action,
      fieldName: field.field,
      beforeValue: toJsonb(field.before),
      afterValue: toJsonb(field.after),
    })),
  );
}
