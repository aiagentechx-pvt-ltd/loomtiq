import { eq } from 'drizzle-orm';
import type { ItemData } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import {
  asUser,
  defineTenantIsolation,
  expectCheckViolation,
  expectPostgres,
  useTestDatabase,
  type SeededTenant,
  type TenantIsolationSubject,
} from '@loomtiq/testing';
import { applyItemChange } from '../../index';
import {
  findItemCopy,
  findItemVariantCopy,
  upsertItemCopies,
  upsertItemVariantCopies,
} from '../../infra/item-copy-repository';
import { itemCopy, itemVariantCopy } from '../../infra/schema';
import { sampleItem, sampleVariant } from './item-copy-fixtures';

const database = useTestDatabase();

function itemSubject(): TenantIsolationSubject {
  return {
    name: 'inventory.item_copy',
    schema: 'inventory',
    table: 'item_copy',
    ownership: 'tenant',
    insertOwn: async (tx, tenant) => {
      const row = sampleItem({ code: 'ISO-ITEM' });
      await upsertItemCopies(tx, tenant.id, [row]);
      return row.id;
    },
    readById: async (tx, id) => findItemCopy(tx, id),
    updateById: async (tx, id) =>
      (
        await tx
          .update(itemCopy)
          .set({ name: 'Touched' })
          .where(eq(itemCopy.id, id))
          .returning({ id: itemCopy.id })
      ).length,
    insertForeign: async (tx, _actor, victim) => {
      await upsertItemCopies(tx, victim.id, [sampleItem({ code: 'FOR' })]);
    },
  };
}

function variantSubject(): TenantIsolationSubject {
  return {
    name: 'inventory.item_variant_copy',
    schema: 'inventory',
    table: 'item_variant_copy',
    ownership: 'tenant',
    insertOwn: async (tx, tenant) => {
      const item = sampleItem({ code: 'ISO-VAR' });
      const variant = sampleVariant(item.id, { code: 'V1' });
      await upsertItemCopies(tx, tenant.id, [item]);
      await upsertItemVariantCopies(tx, tenant.id, [variant]);
      return variant.id;
    },
    readById: async (tx, id) => findItemVariantCopy(tx, id),
    updateById: async (tx, id) =>
      (
        await tx
          .update(itemVariantCopy)
          .set({ label: 'Touched' })
          .where(eq(itemVariantCopy.id, id))
          .returning({ id: itemVariantCopy.id })
      ).length,
    insertForeign: async (tx, actor, victim) => {
      const item = sampleItem({ code: 'FOR-V' });
      await upsertItemCopies(tx, actor.id, [item]);
      await upsertItemVariantCopies(tx, victim.id, [sampleVariant(item.id)]);
    },
  };
}

defineTenantIsolation(itemSubject());
defineTenantIsolation(variantSubject());

describe('inventory item copies', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('INV-T11 TC2 stores item and variant copies from a change', async () => {
    const tenant = database.fixture.tenants[0];
    const user = tenant.users.corporate;
    const item = sampleItem();
    const variant = sampleVariant(item.id);
    await asUser(database, user, (tx) =>
      applyItemChange({ tx, tenantId: tenant.id, change: { item, variant } }),
    );
    const storedItem = await asUser(database, user, (tx) => findItemCopy(tx, item.id));
    const storedVariant = await asUser(database, user, (tx) => findItemVariantCopy(tx, variant.id));
    expect(storedItem).toMatchObject({
      id: item.id,
      code: item.code,
      name: item.name,
      baseUnitId: item.baseUnitId,
      baseDecimals: item.baseDecimals,
      roundMode: item.roundMode,
      active: item.active,
      version: item.version,
      createdBy: item.createdBy,
      updatedBy: item.updatedBy,
    });
    expect(storedItem?.createdAt.toISOString()).toBe(item.createdAt);
    expect(storedItem?.updatedAt.toISOString()).toBe(item.updatedAt);
    expect(storedVariant).toMatchObject({
      id: variant.id,
      itemId: item.id,
      code: variant.code,
      label: variant.label,
      version: variant.version,
    });
  });

  it('INV-T11 TC3 applies a higher version and ignores equal or lower', async () => {
    const tenant = database.fixture.tenants[0];
    const user = tenant.users.corporate;
    const item = sampleItem({ name: 'Bolt', version: 1 });
    const variant = sampleVariant(item.id, { label: 'M8', version: 1 });
    await asUser(database, user, (tx) =>
      applyItemChange({ tx, tenantId: tenant.id, change: { item, variant } }),
    );
    const newerItem = sampleItem({
      ...item,
      name: 'Hex bolt',
      version: 2,
      updatedAt: '2026-01-16T10:00:00.000Z',
    });
    const newerVariant = sampleVariant(item.id, {
      ...variant,
      label: 'M8 hex',
      version: 2,
      updatedAt: '2026-01-16T10:00:00.000Z',
    });
    await asUser(database, user, (tx) =>
      applyItemChange({
        tx,
        tenantId: tenant.id,
        change: { item: newerItem, variant: newerVariant },
      }),
    );
    await asUser(database, user, (tx) =>
      applyItemChange({
        tx,
        tenantId: tenant.id,
        change: { item: newerItem, variant: newerVariant },
      }),
    );
    await asUser(database, user, (tx) =>
      applyItemChange({
        tx,
        tenantId: tenant.id,
        change: {
          item: sampleItem({ ...item, name: 'Old', version: 1 }),
          variant: sampleVariant(item.id, { ...variant, label: 'Old', version: 1 }),
        },
      }),
    );
    const storedItem = await asUser(database, user, (tx) => findItemCopy(tx, item.id));
    const storedVariant = await asUser(database, user, (tx) => findItemVariantCopy(tx, variant.id));
    expect(storedItem).toMatchObject({ name: 'Hex bolt', version: 2 });
    expect(storedVariant).toMatchObject({ label: 'M8 hex', version: 2 });
  });

  it('INV-T11 TC4 creates the item copy when a variant change arrives first', async () => {
    const tenant = database.fixture.tenants[0];
    const user = tenant.users.corporate;
    const item = sampleItem();
    const variant = sampleVariant(item.id);
    await asUser(database, user, (tx) =>
      applyItemChange({ tx, tenantId: tenant.id, change: { item, variant } }),
    );
    expect(await asUser(database, user, (tx) => findItemCopy(tx, item.id))).not.toBeNull();
    expect(
      await asUser(database, user, (tx) => findItemVariantCopy(tx, variant.id)),
    ).not.toBeNull();
  });

  it('INV-T11 TC5 surfaces a database error from a bad change', async () => {
    const tenant = database.fixture.tenants[0];
    const user = tenant.users.corporate;
    const bad = sampleItem({ roundMode: 'floor' as 'half-up' });
    await expectPostgres('23514', () =>
      asUser(database, user, (tx) =>
        applyItemChange({ tx, tenantId: tenant.id, change: { item: bad, variant: null } }),
      ),
    );
  });

  it('INV-T11 TC6 refuses invalid decimals, round mode, missing parent and deleting a parent', async () => {
    const tenant = database.fixture.tenants[0];
    const user = tenant.users.corporate;
    await expectPostgres('23514', () =>
      asUser(database, user, (tx) =>
        upsertItemCopies(tx, tenant.id, [sampleItem({ roundMode: 'floor' as 'half-up' })]),
      ),
    );
    await expectPostgres('23514', () =>
      asUser(database, user, (tx) =>
        upsertItemCopies(tx, tenant.id, [sampleItem({ baseDecimals: 7 })]),
      ),
    );
    await expectPostgres('23503', () =>
      asUser(database, user, (tx) =>
        upsertItemVariantCopies(tx, tenant.id, [sampleVariant(uuidv7())]),
      ),
    );
    const item = sampleItem();
    const variant = sampleVariant(item.id);
    await asUser(database, user, async (tx) => {
      await upsertItemCopies(tx, tenant.id, [item]);
      await upsertItemVariantCopies(tx, tenant.id, [variant]);
    });
    await expectPostgres('23001', () =>
      asUser(database, user, (tx) => tx.delete(itemCopy).where(eq(itemCopy.id, item.id))),
    );
  });

  it('INV-T11 TC9 refuses applying another tenant id in this session', async () => {
    const [home, away] = database.fixture.tenants as [SeededTenant, SeededTenant];
    const item = sampleItem();
    await expectCheckViolation(() =>
      asUser(database, home.users.corporate, (tx) =>
        applyItemChange({ tx, tenantId: away.id, change: { item, variant: null } }),
      ),
    );
  });

  describe('item class', () => {
    /** The copy after each change was applied in turn, as master data's saves do. */
    async function copyAfter(first: ItemData, ...later: ItemData[]) {
      const { id: tenantId, users } = database.fixture.tenants[0];
      for (const item of [first, ...later]) {
        await asUser(database, users.corporate, (tx) =>
          applyItemChange({ tx, tenantId, change: { item, variant: null } }),
        );
      }
      return asUser(database, users.corporate, (tx) => findItemCopy(tx, first.id));
    }

    it('#1456 TC1 copies the class of a new item', async () => {
      expect(await copyAfter(sampleItem({ itemClass: 'class_a' }))).toMatchObject({
        itemClass: 'class_a',
      });
    });

    it('#1456 TC2 takes the class of a later version and not of an older one', async () => {
      const item = sampleItem({ itemClass: 'class_a', version: 2 });

      const stored = await copyAfter(
        item,
        { ...item, itemClass: 'class_b', version: 3 },
        { ...item, itemClass: 'class_c', version: 1 },
      );

      expect(stored).toMatchObject({ itemClass: 'class_b', version: 3 });
    });

    it('#1456 TC3 clears the class when the item has none any more', async () => {
      const item = sampleItem({ itemClass: 'class_a' });

      const stored = await copyAfter(item, { ...item, itemClass: null, version: 2 });

      expect(stored).toMatchObject({ itemClass: null, version: 2 });
    });

    it('#1456 refuses a class that is not a pack code', async () => {
      await expectPostgres('23514', () => copyAfter(sampleItem({ itemClass: 'Class A' })));
    });
  });
});
