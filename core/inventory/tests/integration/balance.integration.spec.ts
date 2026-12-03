import { and, eq } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import {
  asUser,
  defineTenantIsolation,
  expectCheckViolation,
  expectHidden,
  expectPostgres,
  useTestDatabase,
  type SeededTenant,
  type SeededUser,
  type TenantIsolationSubject,
} from '@loomtiq/testing';
import { readBalances } from '../../infra/balance-repository';
import { upsertItemCopies } from '../../infra/item-copy-repository';
import { internStockKey } from '../../infra/stock-key-repository';
import { balance, stockKey } from '../../infra/schema';
import { homeTenant, tenantBranchId, tenantBranchUser } from './branch-fixture';
import { sampleItem } from './item-copy-fixtures';
import {
  availableOwnKey,
  openKey as openStockKey,
  placeStorageBin,
  seedBin,
  seedItem,
} from './stock-seed';

const database = useTestDatabase();
const home = () => homeTenant(database);
const branchOf = tenantBranchId;
const actorAt = tenantBranchUser;

function openKey(
  user: SeededUser,
  input: { branchId: string; itemId: string; locationId: string },
): Promise<string> {
  return openStockKey(database, user, input);
}

async function insertBalanceRow(
  tx: AppDatabase,
  input: {
    tenantId: string;
    actorId: string;
    branchId: string;
    stockKeyId: string;
    stripe?: number;
    qtyBase?: string;
    reservedBase?: string;
  },
): Promise<void> {
  const at = new Date();
  await tx.insert(balance).values({
    tenantId: input.tenantId,
    branchId: input.branchId,
    stockKeyId: input.stockKeyId,
    stripe: input.stripe ?? 0,
    qtyBase: input.qtyBase ?? '0',
    reservedBase: input.reservedBase ?? '0',
    createdBy: input.actorId,
    updatedBy: input.actorId,
    createdAt: at,
    updatedAt: at,
    version: 1,
  });
}

async function storeBalance(
  user: SeededUser,
  input: {
    branchId: string;
    stockKeyId: string;
    stripe?: number;
    qtyBase?: string;
    reservedBase?: string;
  },
): Promise<void> {
  await asUser(database, user, (tx) =>
    insertBalanceRow(tx, {
      tenantId: user.tenantId,
      actorId: user.id,
      ...input,
    }),
  );
}

async function keyWithBalance(
  tx: AppDatabase,
  owner: SeededTenant,
  input: { branchIndex: 0 | 1; label: string },
): Promise<string> {
  const branch = owner.branches[input.branchIndex];
  if (!branch) {
    throw new Error(`tenant needs branch ${input.branchIndex}`);
  }
  const item = sampleItem({ code: input.label });
  await upsertItemCopies(tx, owner.id, [item]);
  const locationId = uuidv7();
  await placeStorageBin(tx, {
    id: locationId,
    tenantId: owner.id,
    actorId: owner.users.corporate.id,
    branchId: branch.id,
    code: input.label.slice(0, 8),
    name: input.label,
  });
  const key = await internStockKey(
    tx,
    { tenantId: owner.id, actorId: owner.users.corporate.id, at: new Date(), version: 1 },
    availableOwnKey({ branchId: branch.id, itemId: item.id, locationId }),
  );
  await insertBalanceRow(tx, {
    tenantId: owner.id,
    actorId: owner.users.corporate.id,
    branchId: branch.id,
    stockKeyId: key.id,
    qtyBase: '1',
  });
  return key.id;
}

function balanceSubject(): TenantIsolationSubject {
  return {
    name: 'inventory.balance',
    schema: 'inventory',
    table: 'balance',
    ownership: 'branch',
    insertOwn: (tx, tenant) => keyWithBalance(tx, tenant, { branchIndex: 0, label: 'ISO-BAL' }),
    readById: async (tx, id) => {
      const rows = await tx.select().from(balance).where(eq(balance.stockKeyId, id)).limit(1);
      return rows[0] ?? null;
    },
    updateById: async (tx, id) =>
      (
        await tx
          .update(balance)
          .set({ reservedBase: '1' })
          .where(eq(balance.stockKeyId, id))
          .returning({ stockKeyId: balance.stockKeyId })
      ).length,
    insertForeign: async (tx, _actor, victim) => {
      await keyWithBalance(tx, victim, { branchIndex: 0, label: 'FOR-BAL' });
    },
  };
}

defineTenantIsolation(balanceSubject());

describe('inventory balance', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('INV-T12b TC2 sums stripes and carries the base unit', async () => {
    const tenant = home();
    const user = tenant.users.corporate;
    const branch = branchOf(tenant, 0);
    const { itemId, baseUnitId } = await seedItem(database, user, 'BOLT');
    const firstKey = await openKey(user, {
      branchId: branch,
      itemId: itemId,
      locationId: await seedBin(database, user, { branchId: branch, code: 'bin_a' }),
    });
    const secondKey = await openKey(user, {
      branchId: branch,
      itemId: itemId,
      locationId: await seedBin(database, user, { branchId: branch, code: 'bin_b' }),
    });
    await storeBalance(user, { branchId: branch, stockKeyId: firstKey, stripe: 0, qtyBase: '0.1' });
    await storeBalance(user, { branchId: branch, stockKeyId: firstKey, stripe: 1, qtyBase: '0.2' });
    await storeBalance(user, { branchId: branch, stockKeyId: secondKey, qtyBase: '4' });
    const ids = [firstKey, secondKey, uuidv7()].sort((left, right) => left.localeCompare(right));
    const rows = await asUser(database, user, (tx) => readBalances(tx, ids));
    const expected = [
      { stockKeyId: firstKey, baseUnitId, onHand: '0.300000', reserved: '0.000000' },
      { stockKeyId: secondKey, baseUnitId, onHand: '4.000000', reserved: '0.000000' },
    ].sort((left, right) => left.stockKeyId.localeCompare(right.stockKeyId));
    expect(rows).toEqual(expected);
  });

  it('INV-T12b TC3 allows negative on-hand and refuses negative reserved', async () => {
    const tenant = home();
    const user = tenant.users.corporate;
    const branch = branchOf(tenant, 0);
    const { itemId } = await seedItem(database, user, 'BOLT');
    const keyId = await openKey(user, {
      branchId: branch,
      itemId: itemId,
      locationId: await seedBin(database, user, { branchId: branch, code: 'bin_a' }),
    });
    await storeBalance(user, { branchId: branch, stockKeyId: keyId, qtyBase: '-1.5' });
    const rows = await asUser(database, user, (tx) => readBalances(tx, [keyId]));
    expect(rows[0]?.onHand).toBe('-1.500000');
    await expectPostgres('23514', () =>
      storeBalance(user, {
        branchId: branch,
        stockKeyId: keyId,
        stripe: 1,
        reservedBase: '-0.1',
      }),
    );
  });

  it('INV-T12b TC4 reads ten keys with one select', async () => {
    const tenant = home();
    const user = tenant.users.corporate;
    const branch = branchOf(tenant, 0);
    const { itemId } = await seedItem(database, user, 'BOLT');
    const keyIds: string[] = [];
    for (let index = 0; index < 10; index += 1) {
      const keyId = await openKey(user, {
      branchId: branch,
      itemId: itemId,
      locationId: await seedBin(database, user, { branchId: branch, code: `bin_${index}` }),
    });
      await storeBalance(user, {
        branchId: branch,
        stockKeyId: keyId,
        qtyBase: String(index + 1),
      });
      keyIds.push(keyId);
    }
    await asUser(database, user, async (tx) => {
      const selectSpy = vi.spyOn(tx, 'select');
      const rows = await readBalances(tx, keyIds);
      expect(selectSpy).toHaveBeenCalledTimes(1);
      expect(rows).toHaveLength(10);
      selectSpy.mockRestore();
    });
  });

  it('INV-T12b TC5 refuses mismatched branch, missing key, bad stripe and duplicates', async () => {
    const tenant = home();
    const user = tenant.users.corporate;
    const firstBranch = branchOf(tenant, 0);
    const secondBranch = branchOf(tenant, 1);
    const { itemId } = await seedItem(database, user, 'BOLT');
    const keyId = await openKey(user, {
      branchId: firstBranch,
      itemId: itemId,
      locationId: await seedBin(database, user, { branchId: firstBranch, code: 'bin_a' }),
    });
    await expectPostgres('23503', () =>
      storeBalance(user, { branchId: secondBranch, stockKeyId: keyId, qtyBase: '1' }),
    );
    await expectPostgres('23503', () =>
      storeBalance(user, { branchId: firstBranch, stockKeyId: uuidv7(), qtyBase: '1' }),
    );
    await expectPostgres('23514', () =>
      storeBalance(user, { branchId: firstBranch, stockKeyId: keyId, stripe: -1, qtyBase: '1' }),
    );
    await storeBalance(user, { branchId: firstBranch, stockKeyId: keyId, stripe: 0, qtyBase: '1' });
    await expectPostgres('23505', () =>
      storeBalance(user, { branchId: firstBranch, stockKeyId: keyId, stripe: 0, qtyBase: '2' }),
    );
  });

  it('INV-T12b TC7 keeps one branch user out of the other branch balance', async () => {
    const tenant = home();
    const firstUser = actorAt(tenant, 0);
    const secondUser = actorAt(tenant, 1);
    const corporate = tenant.users.corporate;
    const secondBranch = branchOf(tenant, 1);
    const { itemId } = await seedItem(database, corporate, 'BOLT');
    const keyId = await openKey(corporate, {
      branchId: secondBranch,
      itemId: itemId,
      locationId: await seedBin(database, corporate, { branchId: secondBranch, code: 'bin_b' }),
    });
    await storeBalance(corporate, { branchId: secondBranch, stockKeyId: keyId, qtyBase: '3' });
    await expectHidden(database, firstUser, async (tx) => {
      const rows = await tx.select().from(balance).where(eq(balance.stockKeyId, keyId)).limit(1);
      return rows[0] ?? null;
    });
    await expectCheckViolation(() =>
      storeBalance(firstUser, {
        branchId: secondBranch,
        stockKeyId: keyId,
        stripe: 1,
        qtyBase: '1',
      }),
    );
    const seen = await asUser(database, secondUser, (tx) => readBalances(tx, [keyId]));
    expect(seen[0]?.stockKeyId).toBe(keyId);
  });

  it('INV-T12b TC10 refuses deleting a stock key that has a balance', async () => {
    const owner = home().users.corporate;
    const site = branchOf(home(), 0);
    const seeded = await seedItem(database, owner, 'HOLD');
    const heldKey = await openKey(owner, {
      branchId: site,
      itemId: seeded.itemId,
      locationId: await seedBin(database, owner, { branchId: site, code: 'hold_bin' }),
    });
    await storeBalance(owner, { branchId: site, stockKeyId: heldKey, qtyBase: '1' });
    await expectPostgres('23001', () =>
      asUser(database, owner, (tx) =>
        tx
          .delete(stockKey)
          .where(and(eq(stockKey.id, heldKey), eq(stockKey.tenantId, owner.tenantId))),
      ),
    );
  });
});
