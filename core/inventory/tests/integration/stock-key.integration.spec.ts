import { count, eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import {
  asUser,
  defineTenantIsolation,
  expectCheckViolation,
  expectHidden,
  useTestDatabase,
  type SeededUser,
  type TenantIsolationSubject,
} from '@loomtiq/testing';
import { upsertItemCopies, upsertItemVariantCopies } from '../../infra/item-copy-repository';
import { findStockKey, internStockKey } from '../../infra/stock-key-repository';
import { itemCopy, itemVariantCopy, location, stockKey } from '../../infra/schema';
import type { StockKeyDimensions } from '../../domain/stock-key';
import { homeTenant, tenantBranchId, tenantBranchUser } from './branch-fixture';
import { sampleItem, sampleVariant } from './item-copy-fixtures';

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
      const locationId = uuidv7();
        id: locationId,
        branchId: branch.id,
        code: 'ISO',
        name: 'Isolation',
      });
      const result = await internStockKey(
        tx,
        { tenantId: tenant.id, actorId: tenant.users.corporate.id, at: new Date(), version: 1 },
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
        id: locationId,
        branchId: branch.id,
        code: 'FOR',
        name: 'Foreign',
      });
      await internStockKey(
        tx,
        { tenantId: victim.id, actorId: victim.users.corporate.id, at: new Date(), version: 1 },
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
    await expectPostgres('23505', () =>
      asUser(database, user, (tx) =>
        tx.insert(stockKey).values({
          id: uuidv7(),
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
    const partyId = uuidv7();
    const segmentId = uuidv7();
    const variants: StockKeyDimensions[] = [
        branchId: branch,
        itemId,
        locationId: firstBin,
        statusReason: 'awaiting_check',
      }),
        branchId: branch,
        itemId,
        locationId: firstBin,
        statusReason: 'held_after_check',
      }),
        branchId: branch,
        itemId,
        locationId: firstBin,
        ownerKind: 'vendor_consigned',
        ownerPartyId: partyId,
      }),
    ];
    const ids = new Set<string>();
    for (const dims of variants) {
      ids.add(result.id);
    }
    expect(ids.size).toBe(variants.length);
    expect(await countKeys(user, itemId)).toBe(variants.length);
  });

  it('INV-T12 TC5 interns one key when two transactions race', async () => {
    const tenant = home();
    const user = tenant.users.corporate;
    const branch = branchId(tenant, 0);
    const [left, right] = await Promise.all([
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
    await expectPostgres('23503', () =>
      asUser(database, user, (tx) =>
        internStockKey(
          tx,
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
        ),
      ),
    );
  });

  it('INV-T12 TC7 refuses bad status, reason and owner combinations', async () => {
    const tenant = home();
    const user = tenant.users.corporate;
    const branch = branchId(tenant, 0);
    const badRows: StockKeyDimensions[] = [
        branchId: branch,
        itemId,
        locationId,
        statusReason: 'Bad Reason',
      }),
        branchId: branch,
        itemId,
        locationId,
        ownerKind: 'own',
        ownerPartyId: uuidv7(),
      }),
        branchId: branch,
        itemId,
        locationId,
        ownerKind: 'vendor_consigned',
        ownerPartyId: null,
      }),
    ];
    for (const dims of badRows) {
      await expectPostgres('23514', () =>
      );
    }
  });

  it('INV-T12 TC9 keeps one branch user out of the other branch key', async () => {
    const tenant = home();
    const firstUser = branchActor(tenant, 0);
    const secondUser = branchActor(tenant, 1);
    const secondBranch = branchId(tenant, 1);
    const corporate = tenant.users.corporate;
    const created = await asUser(database, corporate, (tx) =>
    );
    await expectHidden(database, firstUser, (tx) => findStockKey(tx, created.id));
    await expectCheckViolation(() =>
    );
    const seen = await asUser(database, secondUser, (tx) => findStockKey(tx, created.id));
    expect(seen?.id).toBe(created.id);
  });

  it('INV-T12 TC12 refuses deleting copies or a location a key uses', async () => {
    const tenant = home();
    const user = tenant.users.corporate;
    const branch = branchId(tenant, 0);
    await asUser(database, user, (tx) =>
      internStockKey(
        tx,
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
