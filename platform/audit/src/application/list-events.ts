import {
  and,
  count,
  desc,
  eq,
  gte,
  inArray,
  lte,
  notInArray,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { auditEntry } from '../../infra/schema';
import type { AuditAction } from '../domain/constants';
import { AuditSessionError } from '../domain/errors';
import type { AuditEvent, EventEntry, EventPage, EventQuery, EventRule } from '../domain/events';
import { isActorType, isAuditAction } from '../domain/history';
import type { AuditValue } from '../domain/values';
import { readHistoryTenant } from './session-state';

const OCCURRED_AT =
  sql<string>`to_char(${auditEntry.occurredAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`.as(
    'occurred_at',
  );

/** The stored value of a field as lower-cased text: the after side, or the before side of a delete. */
const fieldText = sql<string>`lower(coalesce(${auditEntry.afterValue}, ${auditEntry.beforeValue}) #>> '{}')`;

function rowMatches(rule: EventRule): SQL {
  return and(
    eq(auditEntry.moduleName, rule.module),
    eq(auditEntry.entity, rule.entity),
    rule.actions ? inArray(auditEntry.action, [...rule.actions]) : undefined,
    rule.fields ? inArray(auditEntry.fieldName, [...rule.fields]) : undefined,
    rule.excludeFields ? notInArray(auditEntry.fieldName, [...rule.excludeFields]) : undefined,
  ) as SQL;
}

function subjectMatches(rule: EventRule, subjects: readonly string[]): SQL {
  const wanted = [...subjects];
  if (rule.subject === 'none') {
    return sql`false`;
  }
  if (rule.subject === 'entity') {
    return inArray(sql`lower(${auditEntry.entityId}::text)`, wanted);
  }
  if (rule.subject === 'actor') {
    return and(
      eq(auditEntry.actorType, 'user'),
      inArray(sql`lower(${auditEntry.actorId}::text)`, wanted),
    ) as SQL;
  }
  return and(eq(auditEntry.fieldName, rule.subject.field), inArray(fieldText, wanted)) as SQL;
}

/**
 * Events for a range of time, newest first. A stored row is one changed field, so the rows of one
 * record in one change set are grouped into one event. Paging and the total count events, in the
 * database. The read runs on the caller's transaction, so row-level security keeps it to the tenant.
 */
export async function listAuditEvents(tx: AppDatabase, query: EventQuery): Promise<EventPage> {
  if (query.rules.length === 0) {
    return { total: 0, events: [] };
  }
  const tenantId = await readHistoryTenant(tx);
  if (!tenantId) {
    return { total: 0, events: [] };
  }
  const subjects = query.subjects?.map((value) => value.toLowerCase());
  const picked = or(...query.rules.map(rowMatches)) as SQL;
  const where = and(
    eq(auditEntry.tenantId, tenantId),
    gte(auditEntry.occurredAt, query.from),
    lte(auditEntry.occurredAt, query.to),
    picked,
  );
  let subjectCheck: SQL | undefined;
  if (subjects !== undefined) {
    subjectCheck =
      subjects.length === 0
        ? sql`false`
        : sql`bool_or(${or(
            ...query.rules.map((rule) => and(rowMatches(rule), subjectMatches(rule, subjects))),
          )})`;
  }
  const firstAt = sql`min(${auditEntry.occurredAt})`;
  const groups = tx
    .select({
      changeSetId: auditEntry.changeSetId,
      moduleName: auditEntry.moduleName,
      entity: auditEntry.entity,
      entityId: auditEntry.entityId,
      firstAt: firstAt.as('first_at'),
    })
    .from(auditEntry)
    .where(where)
    .groupBy(auditEntry.changeSetId, auditEntry.moduleName, auditEntry.entity, auditEntry.entityId)
    .having(subjectCheck)
    .$dynamic();

  const counted = await tx.select({ value: count() }).from(groups.as('event_groups'));
  const total = counted[0]?.value ?? 0;
  const page = await groups
    .orderBy(
      desc(firstAt),
      desc(auditEntry.changeSetId),
      desc(auditEntry.moduleName),
      desc(auditEntry.entity),
      desc(auditEntry.entityId),
    )
    .limit(query.limit)
    .offset(query.offset);
  if (page.length === 0) {
    return { total, events: [] };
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
      moduleName: auditEntry.moduleName,
      entity: auditEntry.entity,
      entityId: auditEntry.entityId,
      action: auditEntry.action,
      fieldName: auditEntry.fieldName,
      beforeValue: auditEntry.beforeValue,
      afterValue: auditEntry.afterValue,
    })
    .from(auditEntry)
    .where(
      and(
        eq(auditEntry.tenantId, tenantId),
        picked,
        or(
          ...page.map((group) =>
            and(
              eq(auditEntry.changeSetId, group.changeSetId),
              eq(auditEntry.moduleName, group.moduleName),
              eq(auditEntry.entity, group.entity),
              eq(auditEntry.entityId, group.entityId),
            ),
          ),
        ),
      ),
    )
    .orderBy(auditEntry.occurredAt, auditEntry.id);

  return { total, events: page.map((group) => fold(group, rows, query.rules)) };
}

interface StoredRow {
  id: string;
  changeSetId: string;
  occurredAt: string;
  actorType: string;
  actorId: string;
  actorLabel: string;
  branchId: string | null;
  moduleName: string;
  entity: string;
  entityId: string;
  action: string;
  fieldName: string;
  beforeValue: unknown;
  afterValue: unknown;
}

function ruleMatchesRow(rule: EventRule, row: StoredRow): boolean {
  return (
    rule.module === row.moduleName &&
    rule.entity === row.entity &&
    (rule.actions === undefined || rule.actions.includes(row.action as AuditAction)) &&
    (rule.fields === undefined || rule.fields.includes(row.fieldName)) &&
    (rule.excludeFields === undefined || !rule.excludeFields.includes(row.fieldName))
  );
}

function fold(
  group: { changeSetId: string; moduleName: string; entity: string; entityId: string },
  all: readonly StoredRow[],
  rules: readonly EventRule[],
): AuditEvent {
  const mine = all.filter(
    (row) =>
      row.changeSetId === group.changeSetId &&
      row.moduleName === group.moduleName &&
      row.entity === group.entity &&
      row.entityId === group.entityId,
  );
  const rule = rules.find((candidate) => mine.some((row) => ruleMatchesRow(candidate, row)));
  const first = mine[0];
  if (!rule || !first || !isActorType(first.actorType)) {
    throw new AuditSessionError('An event group has no rows, or an unexpected actor.');
  }
  const picked = mine.filter((row) => ruleMatchesRow(rule, row));
  const entries = picked.map(toEntry);
  const id = entries.map((entry) => entry.id).sort()[0];
  if (!id) {
    throw new AuditSessionError('An event group has no rows.');
  }
  return {
    id,
    ruleKey: rule.key,
    occurredAt: first.occurredAt,
    changeSetId: group.changeSetId,
    module: group.moduleName,
    entity: group.entity,
    entityId: group.entityId,
    actorType: first.actorType,
    actorId: first.actorId,
    actorLabel: first.actorLabel,
    branchId: first.branchId,
    entries,
  };
}

function toEntry(row: StoredRow): EventEntry {
  if (!isAuditAction(row.action)) {
    throw new AuditSessionError('An audit row has an unexpected action.');
  }
  return {
    id: row.id,
    action: row.action,
    field: row.fieldName,
    before: row.beforeValue === undefined ? null : (row.beforeValue as AuditValue | null),
    after: row.afterValue === undefined ? null : (row.afterValue as AuditValue | null),
  };
}
