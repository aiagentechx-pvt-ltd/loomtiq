import { eq } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import {
  asUser,
  defineTenantIsolation,
  expectPostgres,
  useTestDatabase,
  type SeededTenant,
  type SeededUser,
  type TenantIsolationSubject,
} from '@loomtiq/testing';
import { stampInsert, type WriteStamp } from '@loomtiq/write';
import {
  findItem,
  findVariant,
  insertItem,
  insertVariant,
} from '../../infra/item-repository';
import { item, itemVariant } from '../../infra/schema';

const database = useTestDatabase();

function stampOf(user: SeededUser): WriteStamp {
  return { tenantId: user.tenantId, actorId: user.id, at: new Date(), version: 1 };
}

async function boltItem(
  tx: AppDatabase,
  tenant: SeededTenant,
  overrides: { id?: string; code?: string; name?: string; baseDecimals?: number; roundMode?: string } = {},
): Promise<string> {
  const id = overrides.id ?? uuidv7();
  await insertItem(tx, {
    id,
    code: overrides.code ?? 'BOLT',
    name: overrides.name ?? 'Bolt',
    baseUnitId: uuidv7(),
    baseDecimals: overrides.baseDecimals ?? 0,
    roundMode: overrides.roundMode ?? 'half-up',
    stamp: stampOf(tenant.users.corporate),
  });
  return id;
}

function itemSubject(): TenantIsolationSubject {
  return {
    name: 'master_data.item',
    schema: 'master_data',
    table: 'item',
    ownership: 'tenant',
    insertOwn: async (tx, tenant) => boltItem(tx, tenant, { code: 'ISO-ITEM' }),
    readById: async (tx, id) => findItem(tx, id),
    updateById: async (tx, id) =>
      (
        await tx
          .update(item)
          .set({ name: 'Touched' })
          .where(eq(item.id, id))
          .returning({ id: item.id })
      ).length,
    insertForeign: async (tx, actor, victim) => {
      await tx.insert(item).values({
        id: uuidv7(),
        ...stampInsert({ ...stampOf(actor.users.corporate), tenantId: victim.id }),
        code: 'FOR',
        name: 'Foreign',
        baseUnitId: uuidv7(),
        baseDecimals: 0,
        roundMode: 'half-up',
      });
    },
  };
}

function variantSubject(): TenantIsolationSubject {
  return {
    name: 'master_data.item_variant',
    schema: 'master_data',
    table: 'item_variant',
    ownership: 'tenant',
    insertOwn: async (tx, tenant) => {
      const itemId = await boltItem(tx, tenant, { code: 'ISO-VAR-ITEM' });
      const id = uuidv7();
      await insertVariant(tx, {
        id,
        itemId,
        code: 'STD',
        label: 'Standard',
        sku: null,
        gtin: null,
        stamp: stampOf(tenant.users.corporate),
      });
      return id;
    },
    readById: async (tx, id) => findVariant(tx, id),
    updateById: async (tx, id) =>
      (
        await tx
          .update(itemVariant)
          .set({ label: 'Touched' })
          .where(eq(itemVariant.id, id))
          .returning({ id: itemVariant.id })
      ).length,
    insertForeign: async (tx, actor, victim) => {
      await tx.insert(itemVariant).values({
        id: uuidv7(),
        ...stampInsert({ ...stampOf(actor.users.corporate), tenantId: victim.id }),
        itemId: uuidv7(),
        code: 'FOR',
        label: 'Foreign',
        sku: null,
        gtin: null,
      });
    },
  };
}

defineTenantIsolation(itemSubject());
defineTenantIsolation(variantSubject());

describe('master-data item tables', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('MD-T01 TC2 inserts and reads an item with version 1 and standard columns', async () => {
    const tenant = database.fixture.tenants[0];
    const user = tenant.users.corporate;
    const id = uuidv7();
    const unitId = uuidv7();
    await asUser(database, user, (tx) =>
      insertItem(tx, {
        id,
        code: 'BOLT',
        name: 'Bolt',
        baseUnitId: unitId,
        baseDecimals: 2,
        roundMode: 'half-even',
        stamp: stampOf(user),
      }),
    );
    const row = await asUser(database, user, (tx) => findItem(tx, id));
    expect(row).toMatchObject({
      id,
      code: 'BOLT',
      name: 'Bolt',
      baseUnitId: unitId,
      baseDecimals: 2,
      roundMode: 'half-even',
      active: true,
      version: 1,
      createdBy: user.id,
      updatedBy: user.id,
    });
    expect(row?.createdAt).toBeInstanceOf(Date);
    expect(row?.updatedAt).toBeInstanceOf(Date);
  });

  it('MD-T01 TC3 refuses a case-only code clash and allows the same code in another tenant', async () => {
    const [first, second] = database.fixture.tenants;
    await asUser(database, first.users.corporate, (tx) => boltItem(tx, first, { code: 'Bolt' }));
    await expectPostgres('23505', () =>
      asUser(database, first.users.corporate, (tx) => boltItem(tx, first, { code: 'bolt' })),
    );
    await asUser(database, second.users.corporate, (tx) => boltItem(tx, second, { code: 'Bolt' }));
  });

  it('MD-T01 TC4 refuses invalid base decimals, round mode, blank code, long code and blank name', async () => {
    const tenant = database.fixture.tenants[0];
    const user = tenant.users.corporate;
    await expectPostgres('23514', () =>
      asUser(database, user, (tx) => boltItem(tx, tenant, { code: 'D7', baseDecimals: 7 })),
    );
    await expectPostgres('23514', () =>
      asUser(database, user, (tx) => boltItem(tx, tenant, { code: 'FLOOR', roundMode: 'floor' })),
    );
    await expectPostgres('23514', () =>
      asUser(database, user, (tx) => boltItem(tx, tenant, { code: '' })),
    );
    await expectPostgres('23514', () =>
      asUser(database, user, (tx) => boltItem(tx, tenant, { code: 'x'.repeat(41) })),
    );
    await expectPostgres('23514', () =>
      asUser(database, user, (tx) => boltItem(tx, tenant, { code: 'BLANK', name: '   ' })),
    );
  });

  it('MD-T01 TC6 refuses a variant that names a missing or other-tenant item', async () => {
    const [first, second] = database.fixture.tenants;
    const otherItemId = await asUser(database, second.users.corporate, (tx) =>
      boltItem(tx, second, { code: 'OTHER' }),
    );
    await expectPostgres('23503', () =>
      asUser(database, first.users.corporate, (tx) =>
        insertVariant(tx, {
          id: uuidv7(),
          itemId: uuidv7(),
          code: 'A',
          label: 'Missing',
          sku: null,
          gtin: null,
          stamp: stampOf(first.users.corporate),
        }),
      ),
    );
    await expectPostgres('23503', () =>
      asUser(database, first.users.corporate, (tx) =>
        insertVariant(tx, {
          id: uuidv7(),
          itemId: otherItemId,
          code: 'A',
          label: 'Cross',
          sku: null,
          gtin: null,
          stamp: stampOf(first.users.corporate),
        }),
      ),
    );
  });

  it('MD-T01 TC7 refuses a duplicate variant code under one item and allows it under another', async () => {
    const tenant = database.fixture.tenants[0];
    const user = tenant.users.corporate;
    const firstItem = await asUser(database, user, (tx) => boltItem(tx, tenant, { code: 'I1' }));
    const secondItem = await asUser(database, user, (tx) => boltItem(tx, tenant, { code: 'I2' }));
    await asUser(database, user, (tx) =>
      insertVariant(tx, {
        id: uuidv7(),
        itemId: firstItem,
        code: 'Red',
        label: 'Red',
        sku: null,
        gtin: null,
        stamp: stampOf(user),
      }),
    );
    await expectPostgres('23505', () =>
      asUser(database, user, (tx) =>
        insertVariant(tx, {
          id: uuidv7(),
          itemId: firstItem,
          code: 'red',
          label: 'Again',
          sku: null,
          gtin: null,
          stamp: stampOf(user),
        }),
      ),
    );
    await asUser(database, user, (tx) =>
      insertVariant(tx, {
        id: uuidv7(),
        itemId: secondItem,
        code: 'Red',
        label: 'Red elsewhere',
        sku: null,
        gtin: null,
        stamp: stampOf(user),
      }),
    );
  });

  it('MD-T01 TC8 allows null GTINs, refuses a repeated GTIN and a 9-digit GTIN, allows the same SKU twice', async () => {
    const tenant = database.fixture.tenants[0];
    const user = tenant.users.corporate;
    const itemId = await asUser(database, user, (tx) => boltItem(tx, tenant, { code: 'LABEL' }));
    await asUser(database, user, (tx) =>
      insertVariant(tx, {
        id: uuidv7(),
        itemId,
        code: 'A',
        label: 'A',
        sku: 'SKU-1',
        gtin: null,
        stamp: stampOf(user),
      }),
    );
    await asUser(database, user, (tx) =>
      insertVariant(tx, {
        id: uuidv7(),
        itemId,
        code: 'B',
        label: 'B',
        sku: 'SKU-1',
        gtin: null,
        stamp: stampOf(user),
      }),
    );
    await asUser(database, user, (tx) =>
      insertVariant(tx, {
        id: uuidv7(),
        itemId,
        code: 'C',
        label: 'C',
        sku: null,
        gtin: '12345678',
        stamp: stampOf(user),
      }),
    );
    await expectPostgres('23505', () =>
      asUser(database, user, (tx) =>
        insertVariant(tx, {
          id: uuidv7(),
          itemId,
          code: 'D',
          label: 'D',
          sku: null,
          gtin: '12345678',
          stamp: stampOf(user),
        }),
      ),
    );
    await expectPostgres('23514', () =>
      asUser(database, user, (tx) =>
        insertVariant(tx, {
          id: uuidv7(),
          itemId,
          code: 'E',
          label: 'E',
          sku: null,
          gtin: '123456789',
          stamp: stampOf(user),
        }),
      ),
    );
  });

  it('MD-T01 TC13 refuses deleting an item that has a variant', async () => {
    const tenant = database.fixture.tenants[0];
    const user = tenant.users.corporate;
    const itemId = await asUser(database, user, (tx) => boltItem(tx, tenant, { code: 'KEEP' }));
    await asUser(database, user, (tx) =>
      insertVariant(tx, {
        id: uuidv7(),
        itemId,
        code: 'V',
        label: 'Variant',
        sku: null,
        gtin: null,
        stamp: stampOf(user),
      }),
    );
    await expectPostgres('23001', () =>
      asUser(database, user, (tx) => tx.delete(item).where(eq(item.id, itemId))),
    );
  });
});
