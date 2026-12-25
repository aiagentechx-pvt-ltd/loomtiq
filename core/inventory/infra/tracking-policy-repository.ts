import { and, eq, inArray, sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import { lifeSpanSchema, type LifeSpan } from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { stampInsert, stampUpdate, type WriteStamp } from '@loomtiq/write';
import { balance, stockKey, trackingPolicy } from './schema';

/** The inspection flag of each item that has a policy row; items with none are absent. */
export async function findInspectionRequiredForItems(
  tx: AppDatabase,
  itemIds: readonly string[],
): Promise<ReadonlyMap<string, boolean>> {
  if (itemIds.length === 0) {
    return new Map();
  }
  const rows = await tx
    .select({
      itemId: trackingPolicy.itemId,
      inspectionRequired: trackingPolicy.inspectionRequired,
    })
    .from(trackingPolicy)
    .where(inArray(trackingPolicy.itemId, [...itemIds]));
  return new Map(rows.map((row) => [row.itemId, row.inspectionRequired]));
}

/** Sets the flag, creating the policy row for the item or bumping its version. */
export async function upsertInspectionRequired(
  tx: AppDatabase,
  stamp: WriteStamp,
  policy: { itemId: string; inspectionRequired: boolean },
): Promise<void> {
  await tx
    .insert(trackingPolicy)
    .values({ id: uuidv7(), ...stampInsert(stamp), ...policy })
    .onConflictDoUpdate({
      target: [trackingPolicy.tenantId, trackingPolicy.itemId],
      set: {
        inspectionRequired: policy.inspectionRequired,
        ...stampUpdate(stamp),
        version: sql`${trackingPolicy.version} + 1`,
      },
    });
}

export interface TrackingDimensions {
  lotTracked: boolean;
  expiryRequired: boolean;
  handlingUnitTracked: boolean;
}

function untracked(): TrackingDimensions {
  return { lotTracked: false, expiryRequired: false, handlingUnitTracked: false };
}

/**
 * The three tracking flags for each item. An item with no policy row is not tracked.
 * One query for the whole list.
 */
export async function findTrackingDimensionsForItems(
  tx: AppDatabase,
  itemIds: readonly string[],
): Promise<ReadonlyMap<string, TrackingDimensions>> {
  const dimensions = new Map<string, TrackingDimensions>();
  for (const itemId of itemIds) {
    dimensions.set(itemId, untracked());
  }
  if (dimensions.size === 0) {
    return dimensions;
  }
  const rows = await tx
    .select({
      itemId: trackingPolicy.itemId,
      lotTracked: trackingPolicy.lotTracked,
      expiryRequired: trackingPolicy.expiryRequired,
      handlingUnitTracked: trackingPolicy.handlingUnitTracked,
    })
    .from(trackingPolicy)
    .where(inArray(trackingPolicy.itemId, [...dimensions.keys()]));
  for (const row of rows) {
    dimensions.set(row.itemId, {
      lotTracked: row.lotTracked,
      expiryRequired: row.expiryRequired,
      handlingUnitTracked: row.handlingUnitTracked,
    });
  }
  return dimensions;
}

/** How long an item's lots last, and the least life they need at receipt and at dispatch (ADR-0038 D1, D4). */
export interface LifeRules {
  shelfLife: LifeSpan | null;
  receiptMinimumLife: LifeSpan | null;
  dispatchMinimumLife: LifeSpan | null;
}

function noLifeRules(): LifeRules {
  return { shelfLife: null, receiptMinimumLife: null, dispatchMinimumLife: null };
}

/** The database keeps an amount and its unit together, so no amount means no span. */
function lifeSpanOf(amount: number | null, unit: string | null): LifeSpan | null {
  return amount === null ? null : lifeSpanSchema.parse({ amount, unit });
}

/** The life rules of each item. An item with no policy row has none. One query for the whole list. */
export async function findLifeRulesForItems(
  tx: AppDatabase,
  itemIds: readonly string[],
): Promise<ReadonlyMap<string, LifeRules>> {
  const rules = new Map<string, LifeRules>();
  for (const itemId of itemIds) {
    rules.set(itemId, noLifeRules());
  }
  if (rules.size === 0) {
    return rules;
  }
  const rows = await tx
    .select({
      itemId: trackingPolicy.itemId,
      shelfLifeAmount: trackingPolicy.shelfLifeAmount,
      shelfLifeUnit: trackingPolicy.shelfLifeUnit,
      receiptMinLifeAmount: trackingPolicy.receiptMinLifeAmount,
      receiptMinLifeUnit: trackingPolicy.receiptMinLifeUnit,
      dispatchMinLifeAmount: trackingPolicy.dispatchMinLifeAmount,
      dispatchMinLifeUnit: trackingPolicy.dispatchMinLifeUnit,
    })
    .from(trackingPolicy)
    .where(inArray(trackingPolicy.itemId, [...rules.keys()]));
  for (const row of rows) {
    rules.set(row.itemId, {
      shelfLife: lifeSpanOf(row.shelfLifeAmount, row.shelfLifeUnit),
      receiptMinimumLife: lifeSpanOf(row.receiptMinLifeAmount, row.receiptMinLifeUnit),
      dispatchMinimumLife: lifeSpanOf(row.dispatchMinLifeAmount, row.dispatchMinLifeUnit),
    });
  }
  return rules;
}

/** Sets the three flags and the life rules, creating the policy row for the item or bumping its version. */
export async function upsertTrackingDimensions(
  tx: AppDatabase,
  stamp: WriteStamp,
  policy: { itemId: string } & TrackingDimensions & LifeRules,
): Promise<void> {
  const saved = {
    lotTracked: policy.lotTracked,
    expiryRequired: policy.expiryRequired,
    handlingUnitTracked: policy.handlingUnitTracked,
    shelfLifeAmount: policy.shelfLife?.amount ?? null,
    shelfLifeUnit: policy.shelfLife?.unit ?? null,
    receiptMinLifeAmount: policy.receiptMinimumLife?.amount ?? null,
    receiptMinLifeUnit: policy.receiptMinimumLife?.unit ?? null,
    dispatchMinLifeAmount: policy.dispatchMinimumLife?.amount ?? null,
    dispatchMinLifeUnit: policy.dispatchMinimumLife?.unit ?? null,
  };
  await tx
    .insert(trackingPolicy)
    .values({ id: uuidv7(), ...stampInsert(stamp), itemId: policy.itemId, ...saved })
    .onConflictDoUpdate({
      target: [trackingPolicy.tenantId, trackingPolicy.itemId],
      set: {
        ...saved,
        ...stampUpdate(stamp),
        version: sql`${trackingPolicy.version} + 1`,
      },
    });
}

type DimensionChange = 'on' | 'off' | null;

/** On turns the flag on (stock that lacks the dimension strands); off turns it off. */
function lacksOrCarries(column: SQLWrapper, direction: DimensionChange): SQL {
  if (direction === 'on') {
    return sql`${column} is null`;
  }
  if (direction === 'off') {
    return sql`${column} is not null`;
  }
  return sql`false`;
}

function readStrandedField(value: unknown): 'lotTracked' | 'handlingUnitTracked' | null {
  if (
    value === 'lotTracked' ||
    value === 'handlingUnitTracked' ||
    value === null ||
    value === undefined
  ) {
    return value ?? null;
  }
  throw new Error(`Stranded dimension query returned ${String(value)}.`);
}

/**
 * The field whose change would strand on-hand stock, or null.
 * Lot is named when both a lot change and a handling-unit change would strand stock.
 * One query: stock keys whose stripe balances sum to a non-zero quantity.
 */
export async function findStrandedDimension(
  tx: AppDatabase,
  itemId: string,
  change: { lotChange: DimensionChange; handlingUnitChange: DimensionChange },
): Promise<'lotTracked' | 'handlingUnitTracked' | null> {
  const nonzero = tx
    .select({
      tenantId: balance.tenantId,
      stockKeyId: balance.stockKeyId,
    })
    .from(balance)
    .groupBy(balance.tenantId, balance.stockKeyId)
    .having(sql`sum(${balance.qtyBase}) <> 0`)
    .as('nonzero_balance');
  const lotWouldStrand = lacksOrCarries(stockKey.lotId, change.lotChange);
  const handlingUnitWouldStrand = lacksOrCarries(
    stockKey.handlingUnitId,
    change.handlingUnitChange,
  );
  const [row] = await tx
    .select({
      strandedField: sql<string | null>`case
        when bool_or(${lotWouldStrand}) then 'lotTracked'
        when bool_or(${handlingUnitWouldStrand}) then 'handlingUnitTracked'
        else null
      end`,
    })
    .from(stockKey)
    .innerJoin(
      nonzero,
      and(eq(nonzero.tenantId, stockKey.tenantId), eq(nonzero.stockKeyId, stockKey.id)),
    )
    .where(eq(stockKey.itemId, itemId));
  return readStrandedField(row?.strandedField);
}
