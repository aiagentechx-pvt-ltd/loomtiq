import type { PgInsertValue } from 'drizzle-orm/pg-core';
import type { AppDatabase } from '@loomtiq/db';
import type { SeededTenant } from '@loomtiq/testing';
import {
  stockCheck,
  stockCheckLine,
  stockSnapshot,
  stockSnapshotLine,
} from '../../infra/reconciliation-schema';
import { rowOf, savedAt } from './setup-fixture';

export const takenAt = new Date('2026-12-21T06:00:00Z');

type NewSnapshot = Partial<Omit<PgInsertValue<typeof stockSnapshot>, 'id'>>;
type NewSnapshotLine = Partial<Omit<PgInsertValue<typeof stockSnapshotLine>, 'id'>>;
type NewCheck = Partial<Omit<PgInsertValue<typeof stockCheck>, 'id'>>;
type NewCheckLine = Partial<Omit<PgInsertValue<typeof stockCheckLine>, 'id'>>;

export async function insertSnapshot(
  tx: AppDatabase,
  tenant: SeededTenant,
  overrides: NewSnapshot & { connectionId: string },
): Promise<string> {
  const row = {
    ...rowOf(tenant),
    takenAt,
    fileName: 'stock.csv',
    rowCount: 1,
    importedAt: savedAt,
    importedById: tenant.users.corporate.id,
    importedByName: 'Clerk A',
    ...overrides,
  };
  await tx.insert(stockSnapshot).values(row);
  return row.id;
}

export async function insertSnapshotLine(
  tx: AppDatabase,
  tenant: SeededTenant,
  overrides: NewSnapshotLine & { snapshotId: string },
): Promise<string> {
  const row = {
    ...rowOf(tenant),
    rowNumber: 2,
    itemCode: 'item_a',
    locationCode: 'LOC-A',
    quantityValue: '9.5',
    quantityUnit: 'KGM',
    ...overrides,
  };
  await tx.insert(stockSnapshotLine).values(row);
  return row.id;
}

/** A person's check that compared two items and locations, one of them a mismatch. */
export async function insertCheck(
  tx: AppDatabase,
  tenant: SeededTenant,
  overrides: NewCheck & { connectionId: string; snapshotId: string },
): Promise<string> {
  const row = {
    ...rowOf(tenant),
    checkedAt: savedAt,
    trigger: 'person' as const,
    compared: 2,
    matched: 1,
    mismatched: 1,
    inFlight: 0,
    unitDiffers: 0,
    onlyHere: 0,
    onlyThere: 0,
    ...overrides,
  };
  await tx.insert(stockCheck).values(row);
  return row.id;
}

export async function insertCheckLine(
  tx: AppDatabase,
  tenant: SeededTenant,
  overrides: NewCheckLine & { checkId: string },
): Promise<string> {
  const row = {
    ...rowOf(tenant),
    itemCode: 'item_a',
    locationCode: 'LOC-A',
    hereValue: '10',
    hereUnit: 'KGM',
    thereValue: '9.5',
    thereUnit: 'KGM',
    differenceValue: '0.5',
    result: 'mismatched' as const,
    ...overrides,
  };
  await tx.insert(stockCheckLine).values(row);
  return row.id;
}
