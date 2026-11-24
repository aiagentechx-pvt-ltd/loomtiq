import { sql } from 'drizzle-orm';
import { check, date, index, smallint, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { moduleSchema, standardColumns, uuidV7PrimaryKey } from '@loomtiq/db';
import { companyScopeColumns } from '@loomtiq/tenancy';
import { periodKindCheck, periodStatusCheck } from './checks.sql-escape';

/** Postgres schema `periods`. Fiscal calendars, company-owned (technical plan D12, D37). */
export const periods = moduleSchema('periods');

/**
 * One fiscal year of one company. `calendar_type` leaves room for 4-4-5 and
 * 52/53-week calendars; only `monthly` is generated today. `label` is what
 * numbering series are keyed by, for example `FY27`. A migration adds the
 * `fiscal_year_no_overlap` exclusion constraint.
 */
export const fiscalYear = periods.table(
  'fiscal_year',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...companyScopeColumns(),
    calendarType: text('calendar_type').notNull().default('monthly'),
    label: text('label').notNull(),
    startsOn: date('starts_on', { mode: 'string' }).notNull(),
    endsOn: date('ends_on', { mode: 'string' }).notNull(),
  },
  (table) => [
    uniqueIndex('fiscal_year_label').on(table.tenantId, table.companyId, table.label),
    uniqueIndex('fiscal_year_start').on(table.tenantId, table.companyId, table.startsOn),
    check('fiscal_year_bounds', sql`${table.endsOn} >= ${table.startsOn}`),
    check('fiscal_year_label_not_blank', sql`char_length(btrim(${table.label})) > 0`),
  ],
);

/**
 * A posting period. `period_kind` separates regular periods from a later
 * adjustment period, which may overlap the last regular one: the
 * `fiscal_period_no_overlap` exclusion constraint covers regular periods only.
 */
export const fiscalPeriod = periods.table(
  'fiscal_period',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...companyScopeColumns(),
    fiscalYearId: uuid('fiscal_year_id')
      .notNull()
      .references(() => fiscalYear.id),
    periodKind: text('period_kind').notNull().default('regular'),
    periodNo: smallint('period_no').notNull(),
    startsOn: date('starts_on', { mode: 'string' }).notNull(),
    endsOn: date('ends_on', { mode: 'string' }).notNull(),
    status: text('status').notNull().default('open'),
  },
  (table) => [
    uniqueIndex('fiscal_period_year_no').on(
      table.tenantId,
      table.fiscalYearId,
      table.periodKind,
      table.periodNo,
    ),
    index('fiscal_period_company_dates').on(table.tenantId, table.companyId, table.startsOn),
    check('fiscal_period_no', sql`${table.periodNo} >= 1`),
    check('fiscal_period_bounds', sql`${table.endsOn} >= ${table.startsOn}`),
    check('fiscal_period_status', periodStatusCheck(table.status)),
    check('fiscal_period_kind', periodKindCheck(table.periodKind)),
  ],
);
