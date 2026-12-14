import type { AppDatabase } from '@loomtiq/db';
import { auditEntry } from '../../infra/schema';
import { fieldsToStore } from '../domain/changes';
import { type AuditAction } from '../domain/constants';
import { AuditInputError } from '../domain/errors';
import { assertEntityName, assertModuleName, assertUuid, type AuditField } from '../domain/values';
import { toJsonb } from '../jsonb';
import { readOpenAuditSession, type OpenAuditSession } from './session-state';

export interface AuditChange {
  readonly module: string;
  readonly entity: string;
  readonly entityId: string;
  readonly action: AuditAction;
  /** The record's branch. Null for a tenant-level master. */
  readonly branchId: string | null;
  readonly fields: readonly AuditField[];
}

const INSERT_CHUNK_ROWS = 1000;

export async function appendAudit(tx: AppDatabase, change: AuditChange): Promise<void> {
  await appendAudits(tx, [change]);
}

/** Checks every change, reads the audit session once and inserts all field rows in input order. */
export async function appendAudits(
  tx: AppDatabase,
  changes: readonly AuditChange[],
): Promise<void> {
  if (changes.length === 0) {
    return;
  }
  const checked = changes.map((change) => ({ change, stored: checkChange(change) }));
  const session = await readOpenAuditSession(tx);
  for (const { change } of checked) {
    assertBranchInSession(change, session);
  }
  const rows = checked.flatMap(({ change, stored }) =>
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
  for (let start = 0; start < rows.length; start += INSERT_CHUNK_ROWS) {
    await tx.insert(auditEntry).values(rows.slice(start, start + INSERT_CHUNK_ROWS));
  }
}

function checkChange(change: AuditChange): AuditField[] {
  assertModuleName(change.module);
  assertEntityName(change.entity, 'entity');
  assertUuid(change.entityId, 'entityId');
  if (change.branchId !== null) {
    assertUuid(change.branchId, 'branchId');
  }
  return fieldsToStore(change.action, change.fields);
}

function assertBranchInSession(change: AuditChange, session: OpenAuditSession): void {
  if (
    change.branchId !== null &&
    session.branchIds.length > 0 &&
    !session.branchIds.includes(change.branchId)
  ) {
    throw new AuditInputError('branchId is outside the session branch list.');
  }
}
