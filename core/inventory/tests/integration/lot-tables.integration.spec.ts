import { eq } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import {
  asUser,
  defineAppendOnlyTenantIsolation,
  defineTenantIsolation,
  expectPostgres,
  useTestDatabase,
  type SeededUser,
} from '@loomtiq/testing';
import { stampInsert } from '@loomtiq/write';
import { applyItemChange } from '../../index';
import {
  appendAttributeValues,
  type AttributeValueToAppend,
} from '../../infra/attribute-value-repository';
import { attributeValue } from '../../infra/attribute-value-schema';
import { findOrCreateLots, type LotToStore, type StoredLot } from '../../infra/lot-repository';
import { lot, stockKey } from '../../infra/schema';
import { internStockKey } from '../../infra/stock-key-repository';
import { homeTenant, tenantBranchId } from './branch-fixture';
import { sampleItem } from './item-copy-fixtures';
import { availableOwnKey, placeStorageBin, writeStamp } from './stock-seed';

const database = useTestDatabase();
const home = () => homeTenant(database);

function lotToStore(itemId: string, code: string, originPartyId: string | null = null): LotToStore {
  return {
    itemId,
    code,
    originPartyId,
    originLotCode: null,
    manufactureDate: null,
    expiryDate: null,
    expirySource: null,
    retestDate: null,
  };
}

function requireLot(
  stored: ReadonlyMap<string, ReadonlyMap<string, StoredLot>>,
  itemId: string,
  code: string,
): StoredLot {
  const found = stored.get(itemId)?.get(code);
  if (!found) {
    throw new Error(`Lot ${code} for item ${itemId} was not returned.`);
  }
  return found;
}

async function storeItem(tx: AppDatabase, tenantId: string, code: string): Promise<string> {
  const item = sampleItem({ code });
  await applyItemChange({ tx, tenantId, change: { item, variant: null } });
  return item.id;
}

function textAttribute(lotId: string): AttributeValueToAppend {
  return {
    lotId,
    handlingUnitId: null,
    attributeCode: 'attr_a',
    valueType: 'text',
    valueText: 'red',
    valueDecimal: null,
    valueUnit: null,
    valueDate: null,
    valueBool: null,
    source: 'supplier',
    reasonCode: null,
  };
}

interface PreparedLot {
  itemId: string;
  lotId: string;
}

async function prepareLot(tx: AppDatabase, user: SeededUser): Promise<PreparedLot> {
  const itemId = await storeItem(tx, user.tenantId, `item_${uuidv7().slice(-6)}`);
  const stored = await findOrCreateLots(tx, writeStamp(user), [lotToStore(itemId, 'BASE')]);
  return { itemId, lotId: requireLot(stored, itemId, 'BASE').id };
}

function lotRow(user: SeededUser, itemId: string, code: string) {
  return {
    id: uuidv7(),
    ...stampInsert(writeStamp(user)),
    itemId,
    code,
    originPartyId: null,
    originLotCode: null,
    manufactureDate: null,
    expiryDate: null,
    expirySource: null,
    retestDate: null,
  };
}

function attributeRow(user: SeededUser, lotId: string | null) {
  return {
    id: uuidv7(),
    ...stampInsert(writeStamp(user)),
    lotId,
    handlingUnitId: null,
    attributeCode: 'attr_a',
    valueType: 'text',
    valueText: 'red',
    valueDecimal: null,
    valueUnit: null,
    valueDate: null,
    valueBool: null,
    source: 'supplier',
    reasonCode: null,
  };
}

defineTenantIsolation({
  name: 'inventory.lot',
  schema: 'inventory',
  table: 'lot',
  ownership: 'tenant',
  insertOwn: async (tx, tenant) => {
    const itemId = await storeItem(tx, tenant.id, `iso_${uuidv7().slice(-6)}`);
    const stored = await findOrCreateLots(tx, writeStamp(tenant.users.corporate), [
      lotToStore(itemId, 'ISO'),
    ]);
    return requireLot(stored, itemId, 'ISO').id;
  },
  readById: async (tx, id) => (await tx.select().from(lot).where(eq(lot.id, id)))[0] ?? null,
  updateById: async (tx, id) =>
    (
      await tx
        .update(lot)
        .set({ originLotCode: 'touched' })
        .where(eq(lot.id, id))
        .returning({ id: lot.id })
    ).length,
  insertForeign: async (tx, _actor, victim) => {
    const itemId = await storeItem(tx, victim.id, `for_${uuidv7().slice(-6)}`);
    await findOrCreateLots(tx, writeStamp(victim.users.corporate), [lotToStore(itemId, 'FOREIGN')]);
  },
});

defineAppendOnlyTenantIsolation({
  name: 'inventory.attribute_value',
  schema: 'inventory',
  table: 'attribute_value',
  ownership: 'tenant',
  insertOwn: async (tx, tenant) => {
    const prepared = await prepareLot(tx, tenant.users.corporate);
    const ids = await appendAttributeValues(tx, writeStamp(tenant.users.corporate), [
      textAttribute(prepared.lotId),
    ]);
    const id = ids[0];
    if (ids.length === 0 || id === undefined) {
      throw new Error('the attribute value was not stored');
    }
    return id;
  },
  readById: async (tx, id) =>
    (await tx.select().from(attributeValue).where(eq(attributeValue.id, id)))[0] ?? null,
  attemptUpdateById: async (tx, id) =>
    tx.update(attributeValue).set({ valueText: 'changed' }).where(eq(attributeValue.id, id)),
  insertForeign: async (tx, _actor, victim) => {
    const prepared = await prepareLot(tx, victim.users.corporate);
    await appendAttributeValues(tx, writeStamp(victim.users.corporate), [
      textAttribute(prepared.lotId),
    ]);
  },
});

describe('inventory lot and attribute value tables', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('INV-M2-T08 TC1 stores one lot per item and code, and a second store of that pair is not made', async () => {
    const user = home().users.corporate;
    const originA = uuidv7();
    const originB = uuidv7();
    const stored = await asUser(database, user, async (tx) => {
      const dye = await storeItem(tx, user.tenantId, 'DYE');
      const thread = await storeItem(tx, user.tenantId, 'THREAD');
      const stamp = writeStamp(user);
      const first = await findOrCreateLots(tx, stamp, [
        {
          ...lotToStore(dye, 'LOT-1', originA),
          originLotCode: 'MILL-1',
          manufactureDate: '2026-01-02',
          expiryDate: '2027-01-02',
          retestDate: '2026-06-01',
        },
      ]);
      const second = await findOrCreateLots(tx, stamp, [
        {
          ...lotToStore(dye, 'LOT-1', originB),
          originLotCode: 'MILL-2',
          manufactureDate: '2026-02-02',
          expiryDate: '2027-02-02',
          retestDate: null,
        },
      ]);
      const otherItem = await findOrCreateLots(tx, stamp, [lotToStore(thread, 'LOT-1', originA)]);
      const dyeRows = await tx.select({ id: lot.id }).from(lot).where(eq(lot.itemId, dye));
      return {
        dye,
        thread,
        first: requireLot(first, dye, 'LOT-1'),
        second: requireLot(second, dye, 'LOT-1'),
        other: requireLot(otherItem, thread, 'LOT-1'),
        dyeCount: dyeRows.length,
      };
    });
    expect(stored.first.made).toBe(true);
    expect(stored.second.made).toBe(false);
    expect(stored.second.id).toBe(stored.first.id);
    expect(stored.second.originPartyId).toBe(originA);
    expect(stored.second.originLotCode).toBe('MILL-1');
    expect(stored.second.manufactureDate).toBe('2026-01-02');
    expect(stored.second.expiryDate).toBe('2027-01-02');
    expect(stored.second.retestDate).toBe('2026-06-01');
    expect(stored.dyeCount).toBe(1);
    expect(stored.other.made).toBe(true);
    expect(stored.other.id).not.toBe(stored.first.id);
    expect(stored.other.itemId).toBe(stored.thread);
  });

  it('INV-M2-T08 TC2 keys one call by item and code and makes one lot for a repeated pair', async () => {
    const user = home().users.corporate;
    const stored = await asUser(database, user, async (tx) => {
      const cloth = await storeItem(tx, user.tenantId, 'CLOTH');
      const zip = await storeItem(tx, user.tenantId, 'ZIP');
      const result = await findOrCreateLots(tx, writeStamp(user), [
        lotToStore(cloth, 'ROLL-A'),
        lotToStore(zip, 'ROLL-B'),
        lotToStore(cloth, 'ROLL-A'),
      ]);
      const rows = await tx.select({ id: lot.id }).from(lot);
      return { cloth, zip, result, count: rows.length };
    });
    expect(requireLot(stored.result, stored.cloth, 'ROLL-A').made).toBe(true);
    expect(requireLot(stored.result, stored.zip, 'ROLL-B').made).toBe(true);
    expect(stored.result.get(stored.cloth)?.size).toBe(1);
    expect(stored.count).toBe(2);
  });

  const brokenRules: ReadonlyArray<{
    name: string;
    sqlState: string;
    run: (tx: AppDatabase, user: SeededUser, prepared: PreparedLot) => Promise<unknown>;
  }> = [
    {
      name: 'an attribute value with no lot and no handling unit',
      sqlState: '23514',
      run: (tx, user) => tx.insert(attributeValue).values(attributeRow(user, null)),
    },
    {
      name: 'an attribute value on both a lot and a handling unit',
      sqlState: '23514',
      run: (tx, user, prepared) =>
        tx.insert(attributeValue).values({
          ...attributeRow(user, prepared.lotId),
          handlingUnitId: uuidv7(),
        }),
    },
    {
      name: 'a text value stored only in the decimal column',
      sqlState: '23514',
      run: (tx, user, prepared) =>
        tx.insert(attributeValue).values({
          ...attributeRow(user, prepared.lotId),
          valueText: null,
          valueDecimal: '1',
        }),
    },
    {
      name: 'a value type outside the list',
      sqlState: '23514',
      run: (tx, user, prepared) =>
        tx.insert(attributeValue).values({
          ...attributeRow(user, prepared.lotId),
          valueType: 'nope',
        }),
    },
    {
      name: 'a unit on a text value',
      sqlState: '23514',
      run: (tx, user, prepared) =>
        tx.insert(attributeValue).values({
          ...attributeRow(user, prepared.lotId),
          valueUnit: 'm',
        }),
    },
    {
      name: 'a manufacture date after the expiry date',
      sqlState: '23514',
      run: (tx, user, prepared) =>
        tx.insert(lot).values({
          ...lotRow(user, prepared.itemId, 'LATE'),
          manufactureDate: '2026-06-01',
          expiryDate: '2026-01-01',
        }),
    },
    {
      name: 'the same item and code twice',
      sqlState: '23505',
      run: (tx, user, prepared) => tx.insert(lot).values(lotRow(user, prepared.itemId, 'BASE')),
    },
  ];

  it.each(brokenRules)('INV-M2-T08 TC3 refuses $name', async ({ sqlState, run }) => {
    const user = home().users.corporate;
    const prepared = await asUser(database, user, (tx) => prepareLot(tx, user));
    await expectPostgres(sqlState, () => asUser(database, user, (tx) => run(tx, user, prepared)));
  });

  it('#1543 TC5 refuses an unknown expiry source', async () => {
    const user = home().users.corporate;
    const { itemId } = await asUser(database, user, (tx) => prepareLot(tx, user));
    await expectPostgres('23514', () =>
      asUser(database, user, (tx) =>
        tx.insert(lot).values({ ...lotRow(user, itemId, 'GUESSED'), expirySource: 'guessed' }),
      ),
    );
  });

  it('#1543 TC5 stores a lot with no expiry source', async () => {
    const user = home().users.corporate;
    const { itemId } = await asUser(database, user, (tx) => prepareLot(tx, user));
    const stored = await asUser(database, user, (tx) =>
      tx
        .insert(lot)
        .values({ ...lotRow(user, itemId, 'UNKNOWN'), expirySource: null })
        .returning({ expirySource: lot.expirySource }),
    );
    expect(stored).toEqual([{ expirySource: null }]);
  });

  it("INV-M2-T08 TC4 refuses a stock key that names another item's lot", async () => {
    const user = home().users.corporate;
    const branchId = tenantBranchId(home(), 0);
    const seeded = await asUser(database, user, async (tx) => {
      const dye = await storeItem(tx, user.tenantId, 'DYE-KEY');
      const thread = await storeItem(tx, user.tenantId, 'THREAD-KEY');
      const stored = await findOrCreateLots(tx, writeStamp(user), [lotToStore(dye, 'LOT-K')]);
      const lotId = requireLot(stored, dye, 'LOT-K').id;
      const locationId = uuidv7();
      await placeStorageBin(tx, {
        id: locationId,
        tenantId: user.tenantId,
        actorId: user.id,
        branchId,
        code: `STO-${locationId.slice(-6)}`,
        name: 'Storage',
      });
      await internStockKey(tx, writeStamp(user), {
        ...availableOwnKey({ branchId, itemId: dye, locationId }),
        lotId,
      });
      return { dye, thread, lotId, locationId };
    });
    await expectPostgres('23503', () =>
      asUser(database, user, (tx) =>
        internStockKey(tx, writeStamp(user), {
          ...availableOwnKey({ branchId, itemId: seeded.thread, locationId: seeded.locationId }),
          lotId: seeded.lotId,
        }),
      ),
    );
    const keys = await asUser(database, user, (tx) =>
      tx.select({ itemId: stockKey.itemId }).from(stockKey).where(eq(stockKey.lotId, seeded.lotId)),
    );
    expect(keys).toEqual([{ itemId: seeded.dye }]);
  });

  it('INV-M2-T08 TC5 refuses a delete of an attribute value', async () => {
    const user = home().users.corporate;
    const id = await asUser(database, user, async (tx) => {
      const prepared = await prepareLot(tx, user);
      const ids = await appendAttributeValues(tx, writeStamp(user), [
        {
          ...textAttribute(prepared.lotId),
          valueType: 'decimal',
          valueText: null,
          valueDecimal: '1.5',
          valueUnit: 'm',
          source: 'measured',
        },
      ]);
      const storedId = ids[0];
      if (ids.length === 0 || storedId === undefined) {
        throw new Error('the attribute value was not stored');
      }
      return storedId;
    });
    await expectPostgres('42501', () =>
      asUser(database, user, (tx) => tx.delete(attributeValue).where(eq(attributeValue.id, id))),
    );
    const rows = await asUser(database, user, (tx) =>
      tx
        .select({ valueDecimal: attributeValue.valueDecimal })
        .from(attributeValue)
        .where(eq(attributeValue.id, id)),
    );
    expect(rows).toEqual([{ valueDecimal: '1.500000' }]);
  });
});
