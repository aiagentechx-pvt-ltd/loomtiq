import { sql } from 'drizzle-orm';
import { bigint, check, integer, text, unique, uuid } from 'drizzle-orm/pg-core';
import { moduleSchema, standardColumns, uuidV7PrimaryKey } from '@loomtiq/db';
import { companyScopeColumns } from '@loomtiq/tenancy';

/** Postgres schema `numbering`. Counters for document and master codes (technical plan D13). */
export const numbering = moduleSchema('numbering');

/**
 * One counter. Company-owned. `branch_id` is null for a company-wide series and
 * `fiscal_year_label` is null for a master-code series, so the key treats nulls
 * as equal. `next_value` is the next sequence to hand out. The counter is moved
 * only by `UPDATE ... RETURNING` inside the caller's transaction.
 */
export const numberSeries = numbering.table(
  'number_series',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...companyScopeColumns(),
    branchId: uuid('branch_id'),
    documentType: text('document_type').notNull(),
    fiscalYearLabel: text('fiscal_year_label'),
    prefix: text('prefix').notNull().default(''),
    template: text('template').notNull(),
    maxLength: integer('max_length'),
    nextValue: bigint('next_value', { mode: 'number' }).notNull().default(1),
  },
  (table) => [
    unique('number_series_key')
      .on(
        table.tenantId,
        table.companyId,
        table.branchId,
        table.documentType,
        table.fiscalYearLabel,
      )
      .nullsNotDistinct(),
    check('number_series_next_value', sql`${table.nextValue} >= 1`),
    check('number_series_max_length', sql`${table.maxLength} is null or ${table.maxLength} > 0`),
    check('number_series_type_not_blank', sql`char_length(btrim(${table.documentType})) > 0`),
  ],
);
