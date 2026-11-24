import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  index,
  jsonb,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { moduleSchema, standardColumns, uuidV7PrimaryKey } from '@loomtiq/db';

/** Postgres schema `entitlement`. What a tenant's plan allows, and the ledger of units in use (ADR-0019). */
export const entitlementSchema = moduleSchema('entitlement');

export const ENTITLEMENT_STATES = ['active', 'suspended', 'expired'] as const;

/**
 * One current plan per tenant and product. Applying a plan copies its code, features,
 * limits and dates here (a snapshot, not a pointer to a price list). A change is a new
 * version of the same row through the write pipeline; the audit log keeps the history.
 * A resource kind missing from `limits` is unlimited.
 *
 * `is_default` marks the row the ledger creates for a tenant with no plan, so reservations have
 * a row to lock. It stands for the default plan (every feature, no limits) and has no start date.
 */
export const entitlement = entitlementSchema.table(
  'entitlement',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    product: text('product').notNull(),
    planCode: text('plan_code').notNull(),
    features: text('features')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    limits: jsonb('limits')
      .$type<Record<string, number>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    isDefault: boolean('is_default').notNull().default(false),
    validFrom: date('valid_from', { mode: 'string' }),
    validTo: date('valid_to', { mode: 'string' }),
    state: text('state').notNull().default('active'),
  },
  (table) => [
    unique('entitlement_tenant_product').on(table.tenantId, table.product),
    check('entitlement_state', sql`${table.state} in ('active', 'suspended', 'expired')`),
    check('entitlement_limits_object', sql`jsonb_typeof(${table.limits}) = 'object'`),
    check(
      'entitlement_valid_range',
      sql`${table.validTo} is null or ${table.validTo} >= ${table.validFrom}`,
    ),
    check(
      'entitlement_default_or_dated',
      sql`${table.isDefault} or ${table.validFrom} is not null`,
    ),
    check('entitlement_product_not_blank', sql`char_length(btrim(${table.product})) > 0`),
    check('entitlement_plan_not_blank', sql`char_length(btrim(${table.planCode})) > 0`),
  ],
);

/**
 * One row per unit in use: a seat, a site. A release sets `released_at`; a row is never
 * deleted. A subject holds at most one open row per tenant, product and kind.
 */
export const allocation = entitlementSchema.table(
  'allocation',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    product: text('product').notNull(),
    kind: text('kind').notNull(),
    subject: text('subject').notNull(),
    allocatedAt: timestamp('allocated_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
    releasedAt: timestamp('released_at', { withTimezone: true, mode: 'date' }),
  },
  (table) => [
    uniqueIndex('allocation_open_subject')
      .on(table.tenantId, table.product, table.kind, table.subject)
      .where(sql`${table.releasedAt} is null`),
    index('allocation_open_kind')
      .on(table.tenantId, table.product, table.kind)
      .where(sql`${table.releasedAt} is null`),
    check(
      'allocation_released_after_allocated',
      sql`${table.releasedAt} is null or ${table.releasedAt} >= ${table.allocatedAt}`,
    ),
    check('allocation_kind_not_blank', sql`char_length(btrim(${table.kind})) > 0`),
    check('allocation_subject_not_blank', sql`char_length(btrim(${table.subject})) > 0`),
  ],
);
