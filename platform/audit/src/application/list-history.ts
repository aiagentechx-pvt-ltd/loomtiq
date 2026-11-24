import { and, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { auditEntry } from '../../infra/schema';
import { decodeHistoryCursor, encodeHistoryCursor } from '../domain/cursor';
import {
  assertHistoryTarget,
  isActorType,
  isAuditAction,
  parseHistoryLimit,
  type HistoryEntry,
  type HistoryPage,
  type HistoryQuery,
} from '../domain/history';
import { AuditSessionError } from '../domain/errors';
import { isUuid, type AuditValue } from '../domain/values';
import { readHistoryTenant } from './session-state';

const OCCURRED_AT =
  sql<string>`to_char(${auditEntry.occurredAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`.as(
    'occurred_at',
  );

export async function listRecordHistory(
  tx: AppDatabase,
  query: HistoryQuery,
  branchIds: readonly string[],
): Promise<HistoryPage> {
  assertHistoryTarget(query);
  const limit = parseHistoryLimit(query.limit);
  const cursor =
    query.cursor === undefined || query.cursor === '' ? null : decodeHistoryCursor(query.cursor);
  const tenantId = await readHistoryTenant(tx);
  if (!tenantId) {
    return { items: [], nextCursor: null };
  }
  assertBranchIds(branchIds);

  const branch =
    branchIds.length === 0
      ? isNull(auditEntry.branchId)
      : or(isNull(auditEntry.branchId), inArray(auditEntry.branchId, [...branchIds]));
  if (!branch) {
    throw new AuditSessionError('The transaction branch list could not be applied.');
  }

  const rows = await tx
    .select({
      id: auditEntry.id,
      changeSetId: auditEntry.changeSetId,
      occurredAt: OCCURRED_AT,
      actorType: auditEntry.actorType,
      actorId: auditEntry.actorId,
      actorLabel: auditEntry.actorLabel,
      branchId: auditEntry.branchId,
      action: auditEntry.action,
      fieldName: auditEntry.fieldName,
      beforeValue: auditEntry.beforeValue,
      afterValue: auditEntry.afterValue,
    })
    .from(auditEntry)
    .where(
      and(
        eq(auditEntry.tenantId, tenantId),
        eq(auditEntry.moduleName, query.module),
        eq(auditEntry.entity, query.entity),
        eq(auditEntry.entityId, query.entityId),
        branch,
        cursor
          ? sql`(${auditEntry.occurredAt}, ${auditEntry.id}) < (${cursor.occurredAt}::timestamptz, ${cursor.id}::uuid)`
          : undefined,
      ),
    )
    .orderBy(desc(auditEntry.occurredAt), desc(auditEntry.id))
    .limit(limit + 1);

  const page = rows.slice(0, limit).map(toEntry);
  const last = page[page.length - 1];
  const nextCursor =
    rows.length > limit && last ? encodeHistoryCursor(last.occurredAt, last.id) : null;
  return { items: page, nextCursor };
}

function assertBranchIds(branchIds: readonly string[]): void {
  for (const id of branchIds) {
    if (!isUuid(id)) {
      throw new AuditSessionError('The session branch list is not a list of UUIDs.');
    }
  }
}

function toEntry(row: {
  id: string;
  changeSetId: string;
  occurredAt: string;
  actorType: string;
  actorId: string;
  actorLabel: string;
  branchId: string | null;
  action: string;
  fieldName: string;
  beforeValue: unknown;
  afterValue: unknown;
}): HistoryEntry {
  if (!isActorType(row.actorType) || !isAuditAction(row.action)) {
    throw new AuditSessionError('An audit row has an unexpected actor or action.');
  }
  return {
    id: row.id,
    changeSetId: row.changeSetId,
    occurredAt: row.occurredAt,
    actorType: row.actorType,
    actorId: row.actorId,
    actorLabel: row.actorLabel,
    branchId: row.branchId,
    action: row.action,
    fieldName: row.fieldName,
    before: asValue(row.beforeValue),
    after: asValue(row.afterValue),
  };
}

function asValue(value: unknown): AuditValue | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (Array.isArray(value) || typeof value === 'object') {
    return value as AuditValue;
  }
  return null;
}
