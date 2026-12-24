import { sql } from 'drizzle-orm';
import { check, foreignKey, index, jsonb, text, unique, uuid } from 'drizzle-orm/pg-core';
import { inventoryEventNames } from '@loomtiq/contracts';
import { standardColumns, uuidV7PrimaryKey } from '@loomtiq/db';
import { branchScopeColumns } from '@loomtiq/tenancy';
import { inventory } from './inventory-pg';
import { movement } from './movement-schema';
import { checkInList } from './schema-checks';

/**
 * One event about a posted movement, for consumers outside inventory. It never changes: the
 * application role inserts, and only the cleanup deletes. The row id is the event id, and
 * `created_at` is the movement's posted instant, from the posting's stamp: readers order by it.
 */
export const outboxEvent = inventory.table(
  'outbox_event',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    eventName: text('event_name').notNull(),
    movementId: uuid('movement_id').notNull(),
    /** The reversed movement, or the movement itself, so a reversal follows its original. */
    orderingKey: uuid('ordering_key').notNull(),
    /** Parsed by the schema `eventName` names when it is read. */
    payload: jsonb('payload').notNull(),
  },
  (table) => [
    unique('outbox_event_once_uk').on(table.tenantId, table.movementId, table.eventName),
    // The reader's order (application/read-outbox-events.ts).
    index('outbox_event_created_at_idx').on(table.tenantId, table.createdAt, table.id),
    foreignKey({
      name: 'outbox_event_movement_fk',
      columns: [table.tenantId, table.branchId, table.movementId],
      foreignColumns: [movement.tenantId, movement.branchId, movement.id],
    }).onDelete('restrict'),
    check(
      'outbox_event_name_chk',
      checkInList(sql`${table.eventName}`, Object.values(inventoryEventNames)),
    ),
  ],
);
