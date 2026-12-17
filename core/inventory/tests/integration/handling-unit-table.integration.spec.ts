import { eq, sql } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import {
  asUser,
  defineTenantIsolation,
  expectPostgres,
  useTestDatabase,
  type SeededUser,
} from '@loomtiq/testing';
import { stampInsert, type WriteStamp } from '@loomtiq/write';
import { attributeValue } from '../../infra/attribute-value-schema';
import {
  findOrCreateHandlingUnits,
  type HandlingUnitToStore,
  type StoredHandlingUnit,
} from '../../infra/handling-unit-repository';
import { findOrCreateLots, type LotToStore } from '../../infra/lot-repository';
import { handlingUnit } from '../../infra/handling-unit-schema';
import { internStockKey } from '../../infra/stock-key-repository';
import { applyItemChange } from '../../index';
import { homeTenant, tenantBranchId } from './branch-fixture';
import { sampleItem } from './item-copy-fixtures';
import { availableOwnKey, placeStorageBin, writeStamp } from './stock-seed';

const database = useTestDatabase();
const home = () => homeTenant(database);

function unitToStore(
  code: string,
  options: { typeKey?: string; parentHandlingUnitId?: string | null; branchId?: string } = {},
): HandlingUnitToStore {
  return {
    branchId: options.branchId ?? tenantBranchId(home(), 0),
    code,
    typeKey: options.typeKey ?? 'type_box',
    parentHandlingUnitId: options.parentHandlingUnitId ?? null,
  };
}

function requireUnit(
  stored: ReadonlyMap<string, StoredHandlingUnit>,
  code: string,
): StoredHandlingUnit {
  const found = stored.get(code);
  if (!found) {
    throw new Error(`Handling unit ${code} was not returned.`);
  }
  return found;
}

async function storeItem(tx: AppDatabase, tenantId: string, code: string): Promise<string> {
  const item = sampleItem({ code });
  await applyItemChange({ tx, tenantId, change: { item, variant: null } });
  return item.id;
}

function handlingUnitRow(
  user: SeededUser,
  input: { code: string; typeKey?: string; parentHandlingUnitId?: string | null; id?: string },
) {
  return {
    id: input.id ?? uuidv7(),
    ...stampInsert(writeStamp(user)),
    branchId: tenantBranchId(home(), 0),
    code: input.code,
    typeKey: input.typeKey ?? 'type_box',
    parentHandlingUnitId: input.parentHandlingUnitId ?? null,
  };
}

function attributeRow(user: SeededUser, lotId: string | null, handlingUnitId: string | null) {
  return {
    id: uuidv7(),
    ...stampInsert(writeStamp(user)),
    lotId,
    handlingUnitId,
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

interface PreparedHandlingUnit {
  parentId: string;
  childId: string;
}

async function prepareParentAndChild(
  tx: AppDatabase,
  user: SeededUser,
): Promise<PreparedHandlingUnit> {
  const stored = await findOrCreateHandlingUnits(tx, writeStamp(user), [unitToStore('PALLET-1')]);
  const parentId = requireUnit(stored, 'PALLET-1').id;
  const childStored = await findOrCreateHandlingUnits(tx, writeStamp(user), [
    unitToStore('CARTON-1', { parentHandlingUnitId: parentId }),
  ]);
  return { parentId, childId: requireUnit(childStored, 'CARTON-1').id };
}

defineTenantIsolation({
  name: 'inventory.handling_unit',
  schema: 'inventory',
  table: 'handling_unit',
  ownership: 'tenant',
  insertOwn: async (tx, tenant) => {
    const stored = await findOrCreateHandlingUnits(tx, writeStamp(tenant.users.corporate), [
      unitToStore(`iso_${uuidv7().slice(-6)}`, { branchId: tenantBranchId(tenant, 0) }),
    ]);
    const code = [...stored.keys()][0];
    if (!code) {
      throw new Error('the handling unit was not stored');
    }
    return requireUnit(stored, code).id;
  },
  readById: async (tx, id) =>
    (await tx.select().from(handlingUnit).where(eq(handlingUnit.id, id)))[0] ?? null,
  updateById: async (tx, id) => {
    const row = (await tx.select().from(handlingUnit).where(eq(handlingUnit.id, id)))[0];
    if (!row) {
      return 0;
    }
    const stamp: WriteStamp = {
      tenantId: row.tenantId,
      actorId: row.updatedBy,
      at: new Date(),
      version: 1,
    };
    const stored = await findOrCreateHandlingUnits(tx, stamp, [
      unitToStore(`nest_${uuidv7().slice(-6)}`, { branchId: row.branchId }),
    ]);
    const parentCode = [...stored.keys()][0];
    if (!parentCode) {
      throw new Error('the parent handling unit was not stored');
    }
    const parentId = requireUnit(stored, parentCode).id;
    return (
      await tx
        .update(handlingUnit)
        .set({ parentHandlingUnitId: parentId })
        .where(eq(handlingUnit.id, id))
        .returning({ id: handlingUnit.id })
    ).length;
  },
  insertForeign: async (tx, _actor, victim) => {
    await findOrCreateHandlingUnits(tx, writeStamp(victim.users.corporate), [
      unitToStore(`for_${uuidv7().slice(-6)}`, { branchId: tenantBranchId(victim, 0) }),
    ]);
  },
});

describe('inventory handling unit table', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('INV-M2-T10 TC1 stores one unit per code, and a second store of that code is not made', async () => {
    const user = home().users.corporate;
    const stored = await asUser(database, user, async (tx) => {
      const stamp = writeStamp(user);
      const first = await findOrCreateHandlingUnits(tx, stamp, [unitToStore('ROLL-A')]);
      const second = await findOrCreateHandlingUnits(tx, stamp, [
        unitToStore('ROLL-A', { typeKey: 'type_carton' }),
      ]);
      const other = await findOrCreateHandlingUnits(tx, stamp, [unitToStore('ROLL-B')]);
      const rows = await tx.select({ id: handlingUnit.id }).from(handlingUnit);
      return {
        first: requireUnit(first, 'ROLL-A'),
        second: requireUnit(second, 'ROLL-A'),
        other: requireUnit(other, 'ROLL-B'),
        count: rows.length,
      };
    });
    expect(stored.first.made).toBe(true);
    expect(stored.second.made).toBe(false);
    expect(stored.second.id).toBe(stored.first.id);
    expect(stored.second.typeKey).toBe('type_box');
    expect(stored.count).toBe(2);
    expect(stored.other.made).toBe(true);
    expect(stored.other.id).not.toBe(stored.first.id);
  });

  it('INV-M2-T10b TC1 keeps the branch a unit was made in when the code is stored again for another branch', async () => {
    const user = home().users.corporate;
    const firstBranchId = tenantBranchId(home(), 0);
    const secondBranchId = tenantBranchId(home(), 1);
    const stamp = writeStamp(user);
    const stored = await asUser(database, user, async (tx) => {
      const first = await findOrCreateHandlingUnits(tx, stamp, [
        unitToStore('ROLL-B1', { branchId: firstBranchId }),
      ]);
      const again = await findOrCreateHandlingUnits(tx, stamp, [
        unitToStore('ROLL-B1', { branchId: secondBranchId }),
      ]);
      const rows = await tx
        .select({ branchId: handlingUnit.branchId })
        .from(handlingUnit)
        .where(eq(handlingUnit.code, 'ROLL-B1'));
      return { first: requireUnit(first, 'ROLL-B1'), again: requireUnit(again, 'ROLL-B1'), rows };
    });
    expect(stored.first.branchId).toBe(firstBranchId);
    expect(stored.again.made).toBe(false);
    expect(stored.again.branchId).toBe(firstBranchId);
    expect(stored.rows).toEqual([{ branchId: firstBranchId }]);
  });

  it('INV-M2-T10b TC2 refuses a unit with no branch', async () => {
    const user = home().users.corporate;
    await expectPostgres('23502', () =>
      asUser(database, user, (tx) =>
        tx.insert(handlingUnit).values({
          ...handlingUnitRow(user, { code: 'NO-BRANCH' }),
          branchId: sql<string>`null`,
        }),
      ),
    );
  });

  const brokenRules: ReadonlyArray<{
    name: string;
    sqlState: string;
    run: (tx: AppDatabase, user: SeededUser, prepared: PreparedHandlingUnit) => Promise<unknown>;
  }> = [
    {
      name: 'the same code twice',
      sqlState: '23505',
      run: async (tx, user) => {
        await findOrCreateHandlingUnits(tx, writeStamp(user), [unitToStore('DUP-1')]);
        const id = uuidv7();
        await tx.insert(handlingUnit).values({
          ...handlingUnitRow(user, { code: 'DUP-1' }),
          id,
        });
      },
    },
    {
      name: 'a handling unit as its own parent',
      sqlState: '23514',
      run: async (tx, user) => {
        const id = uuidv7();
        await tx.insert(handlingUnit).values({
          ...handlingUnitRow(user, { code: 'SELF' }),
          id,
          parentHandlingUnitId: id,
        });
      },
    },
    {
      name: 'a type key outside the pattern',
      sqlState: '23514',
      run: (tx, user) =>
        tx.insert(handlingUnit).values(handlingUnitRow(user, { code: 'BAD', typeKey: 'Carton' })),
    },
    {
      name: 'a missing parent handling unit',
      sqlState: '23503',
      run: (tx, user) =>
        tx.insert(handlingUnit).values({
          ...handlingUnitRow(user, { code: 'ORPHAN' }),
          parentHandlingUnitId: uuidv7(),
        }),
    },
    {
      name: 'a stock key that names a missing handling unit',
      sqlState: '23503',
      run: async (tx, user) => {
        const branchId = tenantBranchId(home(), 0);
        const itemId = await storeItem(tx, user.tenantId, 'HU-KEY-ITEM');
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
          ...availableOwnKey({ branchId, itemId, locationId }),
          handlingUnitId: uuidv7(),
        });
      },
    },
    {
      name: 'an attribute value with no lot and no handling unit',
      sqlState: '23514',
      run: (tx, user) => tx.insert(attributeValue).values(attributeRow(user, null, null)),
    },
    {
      name: 'an attribute value on both a lot and a handling unit',
      sqlState: '23514',
      run: async (tx, user, prepared) => {
        const itemId = await storeItem(tx, user.tenantId, 'ATTR-BOTH');
        const lots = await findOrCreateLots(tx, writeStamp(user), [
          {
            itemId,
            code: 'L-1',
            originPartyId: null,
            originLotCode: null,
            manufactureDate: null,
            expiryDate: null,
            retestDate: null,
          } satisfies LotToStore,
        ]);
        const lotId = [...(lots.get(itemId)?.values() ?? [])][0]?.id;
        if (!lotId) {
          throw new Error('the lot was not stored');
        }
        await tx.insert(attributeValue).values(attributeRow(user, lotId, prepared.childId));
      },
    },
  ];

  it.each(brokenRules)('INV-M2-T10 TC2 refuses $name', async ({ sqlState, run }) => {
    const user = home().users.corporate;
    const prepared = await asUser(database, user, (tx) => prepareParentAndChild(tx, user));
    await expectPostgres(sqlState, () => asUser(database, user, (tx) => run(tx, user, prepared)));
  });
});
