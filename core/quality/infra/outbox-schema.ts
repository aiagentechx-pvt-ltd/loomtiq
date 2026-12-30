import { sql } from 'drizzle-orm';
import { check, foreignKey, index, jsonb, text, unique, uuid } from 'drizzle-orm/pg-core';
import { qualityEventNames } from '@loomtiq/contracts';
import { standardColumns, uuidV7PrimaryKey } from '@loomtiq/db';
import { branchScopeColumns } from '@loomtiq/tenancy';
import { checkInList, inspectionRequest, quality } from './schema';

/**
 * Append-only: one event about a judged or decided lot, for the supplier figures and for consumers
 * outside quality. The row id is the event id, and `created_at` is the instant of the command:
 * readers order by it. Events are kept for good, because the supplier figures are rebuilt from them.
 */
export const outboxEvent = quality.table(
  'outbox_event',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    eventName: text('event_name').notNull(),
    requestId: uuid('request_id').notNull(),
    /** Parsed by the schema `eventName` names when it is read. */
    payload: jsonb('payload').notNull(),
  },
  (table) => [
    // A request has one lot result and one decision.
    unique('outbox_event_once_uk').on(table.tenantId, table.requestId, table.eventName),
    // The reader's order (infra/supplier-period-repository.ts).
    index('outbox_event_created_at_idx').on(table.tenantId, table.createdAt, table.id),
    foreignKey({
      name: 'outbox_event_request_fk',
      columns: [table.tenantId, table.branchId, table.requestId],
      foreignColumns: [
        inspectionRequest.tenantId,
        inspectionRequest.branchId,
        inspectionRequest.id,
      ],
    }).onDelete('restrict'),
    check(
      'outbox_event_name_chk',
      checkInList(sql`${table.eventName}`, Object.values(qualityEventNames)),
    ),
  ],
);
