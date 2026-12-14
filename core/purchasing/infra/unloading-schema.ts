import { sql } from 'drizzle-orm';
import { check, foreignKey, index, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { unloadingActions } from '@loomtiq/contracts';
import { standardColumns, uuidV7PrimaryKey } from '@loomtiq/db';
import { branchScopeColumns } from '@loomtiq/tenancy';
import { checkInList } from './check-sql';
import { goodsReceipt, purchasing } from './schema';

/** Append-only: one row per timer action on a draft receipt. Listed in `migration.json` so the app role cannot update or delete it. */
export const goodsReceiptUnloadingEvent = purchasing.table(
  'goods_receipt_unloading_event',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    goodsReceiptId: uuid('goods_receipt_id').notNull(),
    action: text('action', { enum: unloadingActions }).notNull(),
    at: timestamp('at', { withTimezone: true, mode: 'date' }).notNull(),
    /** Set for a pause only. */
    reason: text('reason'),
    /** Names kept as text so the screen shows them without a lookup. */
    byId: uuid('by_id').notNull(),
    byName: text('by_name').notNull(),
  },
  (table) => [
    index('goods_receipt_unloading_event_receipt_idx').on(table.tenantId, table.goodsReceiptId),
    foreignKey({
      name: 'goods_receipt_unloading_event_receipt_fk',
      columns: [table.tenantId, table.branchId, table.goodsReceiptId],
      foreignColumns: [goodsReceipt.tenantId, goodsReceipt.branchId, goodsReceipt.id],
    }).onDelete('restrict'),
    check(
      'goods_receipt_unloading_event_action_chk',
      checkInList(sql`${table.action}`, unloadingActions),
    ),
    check(
      'goods_receipt_unloading_event_reason_chk',
      sql`(${table.reason} is not null) = (${table.action} = 'pause')`,
    ),
  ],
);
