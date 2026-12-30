import { sql } from 'drizzle-orm';
import {
  check,
  date,
  foreignKey,
  index,
  integer,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { standardColumns, uuidV7PrimaryKey } from '@loomtiq/db';
import { quantityColumn } from '@loomtiq/quantity/columns';
import { branchScopeColumns } from '@loomtiq/tenancy';
import { quality } from './schema';

/**
 * The figures of a supplier, item class and month (ADR-0026 decision 9): a read model, projected
 * from the outbox and made again from it, never edited. A lot counts in the month of its first
 * result, by the branch's business date. A row holds one headline measure, so no total mixes two.
 */
export const supplierPeriodStat = quality.table(
  'supplier_period_stat',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    supplierId: uuid('supplier_id').notNull(),
    /** Null for items without a class. */
    itemClass: text('item_class'),
    /** The first day of the month. */
    month: date('month', { mode: 'string' }).notNull(),
    /** Null for lots whose result has no headline figure. */
    headlineMeasureCode: text('headline_measure_code'),
    /** Lots with a result, and lots rejected without one. */
    lotsInspected: integer('lots_inspected').notNull(),
    lotsRejected: integer('lots_rejected').notNull(),
    /** Lots with a decision on their first round, one rejected without a result included. */
    lotsDecided: integer('lots_decided').notNull(),
    /** Those of them that the first decision released whole. */
    lotsPassedFirstTime: integer('lots_passed_first_time').notNull(),
    lotsScored: integer('lots_scored').notNull(),
    /** The headline figures of the scored lots, added up. */
    scoreTotal: quantityColumn('score_total').notNull(),
  },
  (table) => [
    unique('supplier_period_stat_uk')
      .on(
        table.tenantId,
        table.branchId,
        table.supplierId,
        table.itemClass,
        table.month,
        table.headlineMeasureCode,
      )
      .nullsNotDistinct(),
    unique('supplier_period_stat_branch_id_uk').on(table.tenantId, table.branchId, table.id),
    check('supplier_period_stat_month_chk', sql`extract(day from ${table.month}) = 1`),
    check(
      'supplier_period_stat_lots_chk',
      sql`least(${table.lotsInspected}, ${table.lotsRejected}, ${table.lotsPassedFirstTime}, ${table.lotsScored}) >= 0
        and ${table.lotsPassedFirstTime} <= ${table.lotsDecided}`,
    ),
  ],
);

/**
 * The events that the supplier figures already hold, so that an event counts once. The row id is
 * the event id. An event that changes no figure has a row too, without a figure.
 */
export const supplierPeriodEvent = quality.table(
  'supplier_period_event',
  {
    id: uuid('id').primaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    /** The instant of the event, which readers of the outbox order by. */
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull(),
    supplierPeriodStatId: uuid('supplier_period_stat_id'),
  },
  (table) => [
    // Where the last projection stopped.
    index('supplier_period_event_occurred_at_idx').on(table.tenantId, table.occurredAt),
    index('supplier_period_event_stat_idx').on(
      table.tenantId,
      table.branchId,
      table.supplierPeriodStatId,
    ),
    foreignKey({
      name: 'supplier_period_event_stat_fk',
      columns: [table.tenantId, table.branchId, table.supplierPeriodStatId],
      foreignColumns: [
        supplierPeriodStat.tenantId,
        supplierPeriodStat.branchId,
        supplierPeriodStat.id,
      ],
    }).onDelete('restrict'),
  ],
);
