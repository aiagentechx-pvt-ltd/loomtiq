import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { asUser, type SeededUser, type TestDatabase } from '@loomtiq/testing';
import type { WriteStamp } from '@loomtiq/write';
import { applyItemChange, locationPath } from '../../index';
import type { StockKeyDimensions } from '../../domain/stock-key';
import { insertLocation } from '../../infra/location-repository';
import { findOrCreateLots } from '../../infra/lot-repository';
import { internStockKey } from '../../infra/stock-key-repository';
import { sampleItem, sampleVariant } from './item-copy-fixtures';

export function writeStamp(user: SeededUser): WriteStamp {
  return { tenantId: user.tenantId, actorId: user.id, at: new Date(), version: 1 };
}

export async function openKey(
  database: TestDatabase,
  user: SeededUser,
  input: { branchId: string; itemId: string; locationId: string },
): Promise<string> {
  const result = await asUser(database, user, (tx) =>
    internStockKey(tx, writeStamp(user), availableOwnKey(input)),
  );
  return result.id;
}

export async function seedItem(
  database: TestDatabase,
  user: SeededUser,
  code: string,
): Promise<{ itemId: string; variantId: string; baseUnitId: string }> {
  const item = sampleItem({ code });
  const variant = sampleVariant(item.id);
  await asUser(database, user, (tx) =>
    applyItemChange({ tx, tenantId: user.tenantId, change: { item, variant } }),
  );
  return { itemId: item.id, variantId: variant.id, baseUnitId: item.baseUnitId };
}

export async function seedBin(
  database: TestDatabase,
  user: SeededUser,
  input: { branchId: string; code: string },
): Promise<string> {
  const id = uuidv7();
  await asUser(database, user, (tx) =>
    insertLocation(tx, {
      id,
      branchId: input.branchId,
      parentId: null,
      locationType: 'storage',
      code: input.code,
      name: input.code,
      path: locationPath(null, input.code),
      tenantId: user.tenantId,
      actorId: user.id,
      at: new Date(),
    }),
  );
  return id;
}

/** Stores a lot with this code and nothing else, and gives its id. */
export async function storeLot(
  database: TestDatabase,
  user: SeededUser,
  { itemId, code }: { itemId: string; code: string },
): Promise<string> {
  const stored = await asUser(database, user, (tx) =>
    findOrCreateLots(tx, writeStamp(user), [
      {
        itemId,
        code,
        originPartyId: null,
        originLotCode: null,
        manufactureDate: null,
        expiryDate: null,
        expirySource: null,
        retestDate: null,
      },
    ]),
  );
  const lotId = stored.get(itemId)?.get(code)?.id;
  if (lotId === undefined) {
    throw new Error(`lot ${code} was not stored`);
  }
  return lotId;
}

export function availableOwnKey(input: {
  branchId: string;
  itemId: string;
  locationId: string;
  variantId?: string | null;
  status?: string;
  statusReason?: string | null;
  ownerKind?: StockKeyDimensions['ownerKind'];
  ownerPartyId?: string | null;
  segmentId?: string | null;
}): StockKeyDimensions {
  return {
    branchId: input.branchId,
    itemId: input.itemId,
    variantId: input.variantId === undefined ? null : input.variantId,
    locationId: input.locationId,
    lotId: null,
    serialId: null,
    handlingUnitId: null,
    segmentId: input.segmentId ?? null,
    status: input.status ?? 'available',
    statusReason: input.statusReason === undefined ? null : input.statusReason,
    ownerKind: input.ownerKind ?? 'own',
    ownerPartyId: input.ownerPartyId ?? null,
  };
}

export async function placeStorageBin(
  tx: AppDatabase,
  input: {
    id: string;
    tenantId: string;
    actorId: string;
    branchId: string;
    code: string;
    name: string;
  },
): Promise<void> {
  await insertLocation(tx, {
    id: input.id,
    branchId: input.branchId,
    parentId: null,
    locationType: 'storage',
    code: input.code,
    name: input.name,
    path: input.code,
    tenantId: input.tenantId,
    actorId: input.actorId,
    at: new Date(),
  });
}
