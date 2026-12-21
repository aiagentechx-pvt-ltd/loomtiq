import { eq } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import {
  asUser,
  defineAppendOnlyTenantIsolation,
  expectPostgres,
  useTestDatabase,
  type AppendOnlyTenantIsolationSubject,
  type SeededTenant,
} from '@loomtiq/testing';
import {
  countUnitsOfReceipt,
  countUnitsOnPallet,
  findPalletByCode,
  findReceivedUnitOfPackage,
  insertPallet,
  insertPalletClosure,
  insertReceivedUnit,
  type NewReceivedUnitAttribute,
} from '../../infra/received-unit-repository';
import {
  findPalletsOfReceipt,
  findReceivedUnitsOfReceipt,
} from '../../infra/received-unit-queries';
import {
  goodsReceiptPallet,
  goodsReceiptPalletClosure,
  goodsReceiptReceivedUnit,
  goodsReceiptReceivedUnitAttribute,
} from '../../infra/received-unit-schema';
import {
  insertDeclaredPackage,
  insertDocumentChain,
  writerAt,
  type DocumentChain,
  type Writer,
} from './purchasing-fixtures';

const database = useTestDatabase();

const UNIQUE_VIOLATION = '23505';
const FOREIGN_KEY_VIOLATION = '23503';
const INSUFFICIENT_PRIVILEGE = '42501';

function homeTenant(): SeededTenant {
  const [tenant] = database.fixture.tenants;
  if (!tenant) {
    throw new Error('the received unit specs need a seeded tenant');
  }
  return tenant;
}

function inTenant<T>(tenant: SeededTenant, work: (tx: AppDatabase) => Promise<T>): Promise<T> {
  return asUser(database, tenant.users.corporate, work);
}

function stampOf(writer: Writer) {
  return {
    tenantId: writer.tenant.id,
    actorId: writer.tenant.users.corporate.id,
    at: new Date('2026-12-21T09:30:00.000Z'),
    version: 1,
  };
}

function actorOf(writer: Writer) {
  return { id: writer.tenant.users.corporate.id, name: 'Sample Clerk' };
}

/** A draft receipt and the declared packages the units will be received for. */
async function insertReceipt(
  tx: AppDatabase,
  writer: Writer,
): Promise<{ chain: DocumentChain; packageIds: [string, string] }> {
  const chain = await insertDocumentChain(tx, writer);
  const declare = (label: string) =>
    insertDeclaredPackage(tx, writer, {
      expectedReceiptId: chain.expectedReceiptId,
      expectedReceiptLineId: chain.expectedLineId,
      label,
    });
  return { chain, packageIds: [await declare('PKG-000001'), await declare('PKG-000002')] };
}

function openPallet(
  tx: AppDatabase,
  writer: Writer,
  { goodsReceiptId, code }: { goodsReceiptId: string; code: string },
) {
  return insertPallet(tx, {
    goodsReceipt: { id: goodsReceiptId, branchId: writer.branchId },
    code,
    typeKey: 'wooden',
    by: actorOf(writer),
    stamp: stampOf(writer),
  });
}

function receiveUnit(
  tx: AppDatabase,
  writer: Writer,
  where: {
    goodsReceiptId: string;
    palletId: string;
    packageId: string;
    attributes?: readonly NewReceivedUnitAttribute[];
  },
) {
  return insertReceivedUnit(tx, {
    goodsReceipt: { id: where.goodsReceiptId, branchId: writer.branchId },
    expectedReceiptUnitId: where.packageId,
    goodsReceiptPalletId: where.palletId,
    code: `RU-${where.packageId}`,
    typeKey: 'roll',
    quantity: { value: '12.5', unit: 'MTR' },
    attributes: where.attributes ?? [],
    by: actorOf(writer),
    stamp: stampOf(writer),
  });
}

function closePallet(tx: AppDatabase, writer: Writer, palletId: string) {
  return insertPalletClosure(tx, {
    pallet: { id: palletId, branchId: writer.branchId },
    by: actorOf(writer),
    stamp: stampOf(writer),
  });
}

const SHADE: NewReceivedUnitAttribute = {
  attributeCode: 'shade',
  valueText: 'A12',
  valueDecimal: null,
  valueUnit: null,
  valueDate: null,
  valueBool: null,
};
const WIDTH: NewReceivedUnitAttribute = {
  attributeCode: 'width',
  valueText: null,
  valueDecimal: '1.5',
  valueUnit: 'MTR',
  valueDate: null,
  valueBool: null,
};

interface ReceivedFixture {
  goodsReceiptId: string;
  palletId: string;
  unitId: string;
  closureId: string;
}

/** One pallet with one unit and its two attributes, closed. */
async function seedClosedPallet(tx: AppDatabase, writer: Writer): Promise<ReceivedFixture> {
  const { chain, packageIds } = await insertReceipt(tx, writer);
  const goodsReceiptId = chain.receiptId;
  const palletId = await openPallet(tx, writer, { goodsReceiptId, code: 'PAL-1' });
  const unitId = await receiveUnit(tx, writer, {
    goodsReceiptId,
    palletId,
    packageId: packageIds[0],
    attributes: [SHADE, WIDTH],
  });
  return { goodsReceiptId, palletId, unitId, closureId: await closePallet(tx, writer, palletId) };
}

async function seedOwn(tx: AppDatabase, tenant: SeededTenant): Promise<ReceivedFixture> {
  return seedClosedPallet(tx, writerAt(tenant, 0));
}

interface TableUnderTest {
  table: string;
  pick: (seeded: ReceivedFixture) => string;
  read: (tx: AppDatabase, id: string) => Promise<unknown>;
  attemptUpdate: (tx: AppDatabase, id: string) => Promise<unknown>;
}

function subject({
  table,
  pick,
  read,
  attemptUpdate,
}: TableUnderTest): AppendOnlyTenantIsolationSubject {
  return {
    name: `PUR-FA02 TC6 purchasing.${table}`,
    schema: 'purchasing',
    table,
    ownership: 'branch',
    insertOwn: async (tx, tenant) => pick(await seedOwn(tx, tenant)),
    readById: async (tx, id) => (await read(tx, id)) ?? null,
    attemptUpdateById: attemptUpdate,
    insertForeign: async (tx, _actor, victim) => {
      await seedOwn(tx, victim);
    },
  };
}

// Two-tenant isolation, and the app role cannot update a row, for each of the four tables (the suite names carry PUR-FA02 TC6).
defineAppendOnlyTenantIsolation(
  subject({
    table: 'goods_receipt_pallet',
    pick: (seeded) => seeded.palletId,
    read: async (tx, id) =>
      (await tx.select().from(goodsReceiptPallet).where(eq(goodsReceiptPallet.id, id)))[0],
    attemptUpdate: async (tx, id) =>
      tx
        .update(goodsReceiptPallet)
        .set({ openedByName: 'Someone Else' })
        .where(eq(goodsReceiptPallet.id, id)),
  }),
);
defineAppendOnlyTenantIsolation(
  subject({
    table: 'goods_receipt_received_unit',
    pick: (seeded) => seeded.unitId,
    read: async (tx, id) =>
      (
        await tx.select().from(goodsReceiptReceivedUnit).where(eq(goodsReceiptReceivedUnit.id, id))
      )[0],
    attemptUpdate: async (tx, id) =>
      tx
        .update(goodsReceiptReceivedUnit)
        .set({ receivedByName: 'Someone Else' })
        .where(eq(goodsReceiptReceivedUnit.id, id)),
  }),
);
// The attribute subject is keyed by the unit it belongs to.
defineAppendOnlyTenantIsolation(
  subject({
    table: 'goods_receipt_received_unit_attribute',
    pick: (seeded) => seeded.unitId,
    read: async (tx, unitId) =>
      (
        await tx
          .select()
          .from(goodsReceiptReceivedUnitAttribute)
          .where(eq(goodsReceiptReceivedUnitAttribute.goodsReceiptReceivedUnitId, unitId))
      )[0],
    attemptUpdate: async (tx, unitId) =>
      tx
        .update(goodsReceiptReceivedUnitAttribute)
        .set({ valueText: 'changed' })
        .where(eq(goodsReceiptReceivedUnitAttribute.goodsReceiptReceivedUnitId, unitId)),
  }),
);
defineAppendOnlyTenantIsolation(
  subject({
    table: 'goods_receipt_pallet_closure',
    pick: (seeded) => seeded.closureId,
    read: async (tx, id) =>
      (
        await tx
          .select()
          .from(goodsReceiptPalletClosure)
          .where(eq(goodsReceiptPalletClosure.id, id))
      )[0],
    attemptUpdate: async (tx, id) =>
      tx
        .update(goodsReceiptPalletClosure)
        .set({ closedByName: 'Someone Else' })
        .where(eq(goodsReceiptPalletClosure.id, id)),
  }),
);

describe('received units, pallets and closures', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('PUR-FA02 TC1 reads a unit, its attributes, its pallet and the closure back exactly', async () => {
    const tenant = homeTenant();
    const writer = writerAt(tenant, 0);
    const seeded = await inTenant(tenant, (tx) => seedClosedPallet(tx, writer));
    const read = await inTenant(tenant, async (tx) => ({
      units: await findReceivedUnitsOfReceipt(tx, seeded.goodsReceiptId),
      pallet: await findPalletByCode(tx, seeded.goodsReceiptId, 'PAL-1'),
    }));
    expect(read.units).toHaveLength(1);
    expect(read.units[0]).toMatchObject({
      id: seeded.unitId,
      palletCode: 'PAL-1',
      typeKey: 'roll',
      quantityValue: '12.500000',
      quantityUnit: 'MTR',
      receivedById: writer.tenant.users.corporate.id,
      receivedByName: 'Sample Clerk',
    });
    const attributes = read.units[0]?.attributes ?? [];
    expect(attributes).toHaveLength(2);
    expect(attributes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ attributeCode: 'shade', valueText: 'A12', source: 'measured' }),
        expect.objectContaining({
          attributeCode: 'width',
          valueDecimal: '1.500000',
          valueUnit: 'MTR',
          source: 'measured',
        }),
      ]),
    );
    expect(read.pallet).toMatchObject({
      id: seeded.palletId,
      code: 'PAL-1',
      typeKey: 'wooden',
      closure: { closedById: writer.tenant.users.corporate.id, closedByName: 'Sample Clerk' },
    });
    expect(read.pallet?.closure?.closedAt.toISOString()).toBe('2026-12-21T09:30:00.000Z');
  });

  it('PUR-FA02 TC1 lists pallets with their unit counts in opened order, and counts units', async () => {
    const tenant = homeTenant();
    const writer = writerAt(tenant, 0);
    const counts = await inTenant(tenant, async (tx) => {
      const { chain, packageIds } = await insertReceipt(tx, writer);
      const goodsReceiptId = chain.receiptId;
      const first = await openPallet(tx, writer, { goodsReceiptId, code: 'PAL-1' });
      const second = await openPallet(tx, writer, {
        goodsReceiptId,
        code: 'PAL-2',
      });
      await receiveUnit(tx, writer, { goodsReceiptId, palletId: first, packageId: packageIds[0] });
      await receiveUnit(tx, writer, { goodsReceiptId, palletId: first, packageId: packageIds[1] });
      await closePallet(tx, writer, first);
      return {
        pallets: await findPalletsOfReceipt(tx, goodsReceiptId),
        onFirst: await countUnitsOnPallet(tx, first),
        onSecond: await countUnitsOnPallet(tx, second),
        ofReceipt: await countUnitsOfReceipt(tx, goodsReceiptId),
        ofPackage: await findReceivedUnitOfPackage(tx, goodsReceiptId, packageIds[1]),
        unreceived: await findPalletByCode(tx, goodsReceiptId, 'PAL-9'),
      };
    });
    expect(counts.pallets.map((pallet) => [pallet.code, pallet.unitCount])).toEqual([
      ['PAL-1', 2],
      ['PAL-2', 0],
    ]);
    expect(counts.pallets[0]?.closure).not.toBeNull();
    expect(counts.pallets[1]?.closure).toBeNull();
    expect([counts.onFirst, counts.onSecond, counts.ofReceipt]).toEqual([2, 0, 2]);
    expect(counts.ofPackage).toMatchObject({ code: expect.stringContaining('RU-') });
    expect(counts.unreceived).toBeNull();
  });

  it('PUR-FA02 TC2 refuses a second unit for the same package on a receipt', async () => {
    const tenant = homeTenant();
    const writer = writerAt(tenant, 0);
    const { chain, packageIds } = await inTenant(tenant, (tx) => insertReceipt(tx, writer));
    const where = {
      goodsReceiptId: chain.receiptId,
      palletId: await inTenant(tenant, (tx) =>
        openPallet(tx, writer, { goodsReceiptId: chain.receiptId, code: 'PAL-1' }),
      ),
      packageId: packageIds[0],
    };
    await inTenant(tenant, (tx) => receiveUnit(tx, writer, where));
    await expectPostgres(UNIQUE_VIOLATION, () =>
      inTenant(tenant, (tx) => receiveUnit(tx, writer, where)),
    );
  });

  it('PUR-FA02 TC2 refuses a unit of one receipt on a pallet of another receipt in the same branch', async () => {
    const tenant = homeTenant();
    const writer = writerAt(tenant, 0);
    const receiptA = await inTenant(tenant, (tx) => insertReceipt(tx, writer));
    const receiptB = await inTenant(tenant, (tx) => insertReceipt(tx, writer));
    const palletOfB = await inTenant(tenant, (tx) =>
      openPallet(tx, writer, { goodsReceiptId: receiptB.chain.receiptId, code: 'PAL-1' }),
    );
    await expectPostgres(FOREIGN_KEY_VIOLATION, () =>
      inTenant(tenant, (tx) =>
        receiveUnit(tx, writer, {
          goodsReceiptId: receiptA.chain.receiptId,
          palletId: palletOfB,
          packageId: receiptA.packageIds[0],
        }),
      ),
    );
  });

  it('PUR-FA02 TC3 refuses a second closure of a pallet and a second pallet with the same code', async () => {
    const tenant = homeTenant();
    const writer = writerAt(tenant, 0);
    const { chain } = await inTenant(tenant, (tx) => insertReceipt(tx, writer));
    const palletId = await inTenant(tenant, (tx) =>
      openPallet(tx, writer, { goodsReceiptId: chain.receiptId, code: 'PAL-1' }),
    );
    await inTenant(tenant, (tx) => closePallet(tx, writer, palletId));
    await expectPostgres(UNIQUE_VIOLATION, () =>
      inTenant(tenant, (tx) => closePallet(tx, writer, palletId)),
    );
    await expectPostgres(UNIQUE_VIOLATION, () =>
      inTenant(tenant, (tx) =>
        openPallet(tx, writer, { goodsReceiptId: chain.receiptId, code: 'PAL-1' }),
      ),
    );
  });

  it('PUR-FA02 TC4 refuses to delete a unit, an attribute, a pallet or a closure', async () => {
    const tenant = homeTenant();
    const seeded = await inTenant(tenant, (tx) => seedOwn(tx, tenant));
    const deletes = [
      (tx: AppDatabase) => tx.delete(goodsReceiptReceivedUnitAttribute),
      (tx: AppDatabase) =>
        tx.delete(goodsReceiptReceivedUnit).where(eq(goodsReceiptReceivedUnit.id, seeded.unitId)),
      (tx: AppDatabase) =>
        tx
          .delete(goodsReceiptPalletClosure)
          .where(eq(goodsReceiptPalletClosure.id, seeded.closureId)),
      (tx: AppDatabase) =>
        tx.delete(goodsReceiptPallet).where(eq(goodsReceiptPallet.id, seeded.palletId)),
    ];
    for (const attemptDelete of deletes) {
      await expectPostgres(INSUFFICIENT_PRIVILEGE, () => inTenant(tenant, attemptDelete));
    }
  });
});
