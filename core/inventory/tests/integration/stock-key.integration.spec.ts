import { count, eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import {
  asUser,
  defineTenantIsolation,
  expectCheckViolation,
  expectHidden,
  expectPostgres,
  useTestDatabase,
  type SeededUser,
  type TenantIsolationSubject,
} from '@loomtiq/testing';
import { stampInsert } from '@loomtiq/write';
import { upsertItemCopies, upsertItemVariantCopies } from '../../infra/item-copy-repository';
import { findStockKey, internStockKey } from '../../infra/stock-key-repository';
import { itemCopy, itemVariantCopy, location, stockKey } from '../../infra/schema';
import type { StockKeyDimensions } from '../../domain/stock-key';
import { homeTenant, tenantBranchId, tenantBranchUser } from './branch-fixture';
import { sampleItem, sampleVariant } from './item-copy-fixtures';
import {
  availableOwnKey,
  placeStorageBin,
  seedBin,
  seedItem,
  writeStamp,
} from './stock-seed';

const database = useTestDatabase();
const home = () => homeTenant(database);
const branchId = tenantBranchId;
const branchActor = tenantBranchUser;

async function countKeys(user: SeededUser, itemId: string): Promise<number> {
  const rows = await asUser(database, user, (tx) =>
    tx.select({ value: count() }).from(stockKey).where(eq(stockKey.itemId, itemId)),
  );
  return Number(rows[0]?.value ?? 0);
}

function stockKeySubject(): TenantIsolationSubject {
  return {
    name: 'inventory.stock_key',
    schema: 'inventory',
    table: 'stock_key',
    ownership: 'branch',
    insertOwn: async (tx, tenant) => {
      const branch = tenant.branches[0];
      if (!branch) {
        throw new Error('tenant has no branch');
      }
      const item = sampleItem({ code: 'ISO-SK' });
      await upsertItemCopies(tx, tenant.id, [item]);
      await upsertItemVariantCopies(tx, tenant.id, [sampleVariant(item.id)]);
      const locationId = uuidv7();
      await placeStorageBin(tx, {
        id: locationId,
        tenantId: tenant.id,
        actorId: tenant.users.corporate.id,
        branchId: branch.id,
        code: 'ISO',
        name: 'Isolation',
      });
      const result = await internStockKey(
        tx,
        { tenantId: tenant.id, actorId: tenant.users.corporate.id, at: new Date(), version: 1 },
        availableOwnKey({ branchId: branch.id, itemId: item.id, locationId }),
      );
      return result.id;
    },
    readById: async (tx, id) => findStockKey(tx, id),
    updateById: async (tx, id) =>
      (
        await tx
          .update(stockKey)
          .set({ statusReason: 'awaiting_check' })
          .where(eq(stockKey.id, id))
          .returning({ id: stockKey.id })
      ).length,
    insertForeign: async (tx, _actor, victim) => {
      const branch = victim.branches[0];
      if (!branch) {
        throw new Error('victim has no branch');
      }
      const item = sampleItem({ code: 'FOR-SK' });
      await upsertItemCopies(tx, victim.id, [item]);
      const locationId = uuidv7();
      await placeStorageBin(tx, {
        id: locationId,
        tenantId: victim.id,
        actorId: victim.users.corporate.id,
        branchId: branch.id,
        code: 'FOR',
        name: 'Foreign',
      });
      await internStockKey(
        tx,
        { tenantId: victim.id, actorId: victim.users.corporate.id, at: new Date(), version: 1 },
        availableOwnKey({ branchId: branch.id, itemId: item.id, locationId }),
      );
    },
  };
}

defineTenantIsolation(stockKeySubject());

describe('inventory stock key', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('INV-T12 TC2 interns the same dimensions once', async () => {
    const tenant = home();
    const user = tenant.users.corporate;
    const branch = branchId(tenant, 0);
    const { itemId } = await seedItem(database, user, 'BOLT');
    const locationId = await seedBin(database, user, { branchId: branch, code: 'bin_a' });
    const dims = availableOwnKey({ branchId: branch, itemId, locationId });
    const first = await asUser(database, user, (tx) => internStockKey(tx, writeStamp(user), dims));
    const second = await asUser(database, user, (tx) => internStockKey(tx, writeStamp(user), dims));
    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(second.id).toBe(first.id);
    expect(await countKeys(user, itemId)).toBe(1);
    const row = await asUser(database, user, (tx) => findStockKey(tx, first.id));
    expect(row?.variantId).toBeNull();
    expect(row?.lotId).toBeNull();
  });

  it('INV-T12 TC3 refuses a direct duplicate insert under NULLS NOT DISTINCT', async () => {
    const tenant = home();
    const user = tenant.users.corporate;
    const branch = branchId(tenant, 0);
    const { itemId } = await seedItem(database, user, 'BOLT');
    const locationId = await seedBin(database, user, { branchId: branch, code: 'bin_a' });
    const dims = availableOwnKey({ branchId: branch, itemId, locationId });
    await asUser(database, user, (tx) => internStockKey(tx, writeStamp(user), dims));
    await expectPostgres('23505', () =>
      asUser(database, user, (tx) =>
        tx.insert(stockKey).values({
          id: uuidv7(),
          ...stampInsert(writeStamp(user)),
          branchId: dims.branchId,
          itemId: dims.itemId,
          variantId: dims.variantId,
          locationId: dims.locationId,
          lotId: dims.lotId,
          serialId: dims.serialId,
          handlingUnitId: dims.handlingUnitId,
          segmentId: dims.segmentId,
          status: dims.status,
          statusReason: dims.statusReason,
          ownerKind: dims.ownerKind,
          ownerPartyId: dims.ownerPartyId,
        }),
      ),
    );
  });

  it('INV-T12 TC4 separates keys that differ in one dimension', async () => {
    const tenant = home();
    const user = tenant.users.corporate;
    const branch = branchId(tenant, 0);
    const { itemId } = await seedItem(database, user, 'BOLT');
    const firstBin = await seedBin(database, user, { branchId: branch, code: 'bin_a' });
    const secondBin = await seedBin(database, user, { branchId: branch, code: 'bin_b' });
    const partyId = uuidv7();
    const segmentId = uuidv7();
    const variants: StockKeyDimensions[] = [
      availableOwnKey({
        branchId: branch,
        itemId,
        locationId: firstBin,
        statusReason: 'awaiting_check',
      }),
      availableOwnKey({
        branchId: branch,
        itemId,
        locationId: firstBin,
        statusReason: 'held_after_check',
      }),
      availableOwnKey({ branchId: branch, itemId, locationId: firstBin, status: 'quality_hold' }),
      availableOwnKey({ branchId: branch, itemId, locationId: secondBin }),
      availableOwnKey({
        branchId: branch,
        itemId,
        locationId: firstBin,
        ownerKind: 'vendor_consigned',
        ownerPartyId: partyId,
      }),
      availableOwnKey({ branchId: branch, itemId, locationId: firstBin, segmentId }),
    ];
    const ids = new Set<string>();
    for (const dims of variants) {
      const result = await asUser(database, user, (tx) =>
        internStockKey(tx, writeStamp(user), dims),
      );
      ids.add(result.id);
    }
    expect(ids.size).toBe(variants.length);
    expect(await countKeys(user, itemId)).toBe(variants.length);
  });

  it('INV-T12 TC5 interns one key when two transactions race', async () => {
    const tenant = home();
    const user = tenant.users.corporate;
    const branch = branchId(tenant, 0);
    const { itemId } = await seedItem(database, user, 'BOLT');
    const locationId = await seedBin(database, user, { branchId: branch, code: 'bin_a' });
    const dims = availableOwnKey({ branchId: branch, itemId, locationId });
    const [left, right] = await Promise.all([
      asUser(database, user, (tx) => internStockKey(tx, writeStamp(user), dims)),
      asUser(database, user, (tx) => internStockKey(tx, writeStamp(user), dims)),
    ]);
    expect(left.id).toBe(right.id);
    expect(await countKeys(user, itemId)).toBe(1);
  });

  it('INV-T12 TC6 refuses mismatched foreign keys', async () => {
    const tenant = home();
    const other = database.fixture.tenants[1];
    if (!other) {
      throw new Error('the fixture needs a second tenant');
    }
    const user = tenant.users.corporate;
    const branch = branchId(tenant, 0);
    const otherBranch = branchId(tenant, 1);
    const first = await seedItem(database, user, 'ITEM_A');
    const second = await seedItem(database, user, 'ITEM_B');
    const locationHere = await seedBin(database, user, { branchId: branch, code: 'bin_a' });
    const locationThere = await seedBin(database, user, { branchId: otherBranch, code: 'bin_b' });
    const otherItem = await seedItem(database, other.users.corporate, 'OTHER');
    await expectPostgres('23503', () =>
      asUser(database, user, (tx) =>
        internStockKey(
          tx,
          writeStamp(user),
          availableOwnKey({
            branchId: branch,
            itemId: first.itemId,
            locationId: locationHere,
            variantId: second.variantId,
          }),
        ),
      ),
    );
    await expectPostgres('23503', () =>
      asUser(database, user, (tx) =>
        internStockKey(
          tx,
          writeStamp(user),
          availableOwnKey({
            branchId: branch,
            itemId: otherItem.itemId,
            locationId: locationHere,
          }),
        ),
      ),
    );
    await expectPostgres('23503', () =>
      asUser(database, user, (tx) =>
        internStockKey(
          tx,
          writeStamp(user),
          availableOwnKey({
            branchId: branch,
            itemId: first.itemId,
            locationId: locationThere,
          }),
        ),
      ),
    );
    await expectPostgres('23503', () =>
      asUser(database, user, (tx) =>
        internStockKey(
          tx,
          writeStamp(user),
          availableOwnKey({ branchId: branch, itemId: uuidv7(), locationId: locationHere }),
        ),
      ),
    );
  });

  it('INV-T12 TC7 refuses bad status, reason and owner combinations', async () => {
    const tenant = home();
    const user = tenant.users.corporate;
    const branch = branchId(tenant, 0);
    const { itemId } = await seedItem(database, user, 'BOLT');
    const locationId = await seedBin(database, user, { branchId: branch, code: 'bin_a' });
    const badRows: StockKeyDimensions[] = [
      availableOwnKey({ branchId: branch, itemId, locationId, status: 'sold' }),
      availableOwnKey({
        branchId: branch,
        itemId,
        locationId,
        statusReason: 'Bad Reason',
      }),
      availableOwnKey({
        branchId: branch,
        itemId,
        locationId,
        ownerKind: 'own',
        ownerPartyId: uuidv7(),
      }),
      availableOwnKey({
        branchId: branch,
        itemId,
        locationId,
        ownerKind: 'vendor_consigned',
        ownerPartyId: null,
      }),
    ];
    for (const dims of badRows) {
      await expectPostgres('23514', () =>
        asUser(database, user, (tx) => internStockKey(tx, writeStamp(user), dims)),
      );
    }
  });

  it('INV-T12 TC9 keeps one branch user out of the other branch key', async () => {
    const tenant = home();
    const firstUser = branchActor(tenant, 0);
    const secondUser = branchActor(tenant, 1);
    const secondBranch = branchId(tenant, 1);
    const corporate = tenant.users.corporate;
    const { itemId } = await seedItem(database, corporate, 'BOLT');
    const locationId = await seedBin(database, corporate, { branchId: secondBranch, code: 'bin_b' });
    const dims = availableOwnKey({ branchId: secondBranch, itemId, locationId });
    const created = await asUser(database, corporate, (tx) =>
      internStockKey(tx, writeStamp(corporate), dims),
    );
    await expectHidden(database, firstUser, (tx) => findStockKey(tx, created.id));
    await expectCheckViolation(() =>
      asUser(database, firstUser, (tx) => internStockKey(tx, writeStamp(firstUser), dims)),
    );
    const seen = await asUser(database, secondUser, (tx) => findStockKey(tx, created.id));
    expect(seen?.id).toBe(created.id);
  });

  it('INV-T12 TC12 refuses deleting copies or a location a key uses', async () => {
    const tenant = home();
    const user = tenant.users.corporate;
    const branch = branchId(tenant, 0);
    const { itemId, variantId } = await seedItem(database, user, 'BOLT');
    const locationId = await seedBin(database, user, { branchId: branch, code: 'bin_a' });
    await asUser(database, user, (tx) =>
      internStockKey(
        tx,
        writeStamp(user),
        availableOwnKey({ branchId: branch, itemId, locationId, variantId }),
      ),
    );
    await expectPostgres('23001', () =>
      asUser(database, user, (tx) => tx.delete(itemCopy).where(eq(itemCopy.id, itemId))),
    );
    await expectPostgres('23001', () =>
      asUser(database, user, (tx) =>
        tx.delete(itemVariantCopy).where(eq(itemVariantCopy.id, variantId)),
      ),
    );
    await expectPostgres('23001', () =>
      asUser(database, user, (tx) => tx.delete(location).where(eq(location.id, locationId))),
    );
  });
});
