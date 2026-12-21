import { eq } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import {
  asUser,
  defineAppendOnlyTenantIsolation,
  defineTenantIsolation,
  expectPostgres,
  type SeededTenant,
} from '@loomtiq/testing';
import { stampInsert } from '@loomtiq/write';
import { insertInspectionRequest } from '../../infra/request-repository';
import { insertRequestStockKeys } from '../../infra/request-stock-key-repository';
import {
  characteristicResult,
  defectRecord,
  inspection,
  inspectionUnit,
  resultVoid,
} from '../../infra/schema';
import { branchOf, database, home, itemId, stampFor } from './request-fixtures';

const UNIT = 'unit_a';
const STOCK_KEY = 'key-1';
const UNIQUE_VIOLATION = '23505';
const CHECK_VIOLATION = '23514';
const PARAMS = '{"limit":"40"}';

interface SeededUnit {
  readonly branchId: string;
  readonly requestId: string;
  readonly inspectionId: string;
  readonly unitId: string;
}

/** A request with one stock key, its inspection and one unit, owned by the tenant's first branch. */
async function seedUnit(
  tx: AppDatabase,
  tenant: SeededTenant,
  number: string,
): Promise<SeededUnit> {
  const stamp = stampFor(tenant);
  const branchId = branchOf(tenant, 0).id;
  const requestId = uuidv7();
  await insertInspectionRequest(tx, stamp, {
    id: requestId,
    branchId,
    number,
    kind: 'incoming',
    source: 'manual',
    itemId,
    lotCode: 'LOT',
    lotValue: '1',
    lotUnit: UNIT,
    priority: 'normal',
    state: 'ready',
  });
  await insertRequestStockKeys(tx, stamp, {
    requestId,
    branchId,
    keys: [
      { stockKeyId: STOCK_KEY, handlingUnitCode: 'HU-1', quantityValue: '1', quantityUnit: UNIT },
    ],
  });
  const [run] = await tx
    .insert(inspection)
    .values({
      ...stampInsert(stamp),
      branchId,
      requestId,
      standardCode: 'std_a',
      standardVersion: 1,
      packVersion: '1.0.0',
      methodKey: 'method_a',
      methodVersion: 1,
      minimumUnits: 1,
      paramsSnapshot: PARAMS,
      state: 'open',
      startedByName: 'Inspector A',
    })
    .returning({ id: inspection.id });
  if (!run) {
    throw new Error('the inspection was not stored');
  }
  const [unit] = await tx
    .insert(inspectionUnit)
    .values({
      ...stampInsert(stamp),
      branchId,
      inspectionId: run.id,
      requestId,
      stockKeyId: STOCK_KEY,
      label: 'HU-1',
      quantityValue: '1',
      quantityUnit: UNIT,
      position: 1,
      state: 'open',
    })
    .returning({ id: inspectionUnit.id });
  if (!unit) {
    throw new Error('the unit was not stored');
  }
  return { branchId, requestId, inspectionId: run.id, unitId: unit.id };
}

function measurementRow(tenant: SeededTenant, seeded: SeededUnit) {
  return {
    ...stampInsert(stampFor(tenant)),
    branchId: seeded.branchId,
    unitId: seeded.unitId,
    characteristicCode: 'length',
    value: '10.5',
    unit: UNIT,
    recordedByName: 'Inspector A',
  };
}

function defectRow(tenant: SeededTenant, seeded: SeededUnit) {
  return {
    ...stampInsert(stampFor(tenant)),
    branchId: seeded.branchId,
    unitId: seeded.unitId,
    defectCode: 'defect_a',
    severityClass: 'minor',
    alongValue: '2',
    alongUnit: UNIT,
    zone: 'zone_a',
    recordedByName: 'Inspector A',
  };
}

function voidRow(
  tenant: SeededTenant,
  seeded: SeededUnit,
  lines: { characteristicResultId?: string; defectRecordId?: string },
) {
  return {
    ...stampInsert(stampFor(tenant)),
    branchId: seeded.branchId,
    ...lines,
    reason: 'wrong entry',
    voidedByName: 'Inspector A',
  };
}

async function seedMeasurement(tx: AppDatabase, tenant: SeededTenant, number: string) {
  const seeded = await seedUnit(tx, tenant, number);
  const [row] = await tx
    .insert(characteristicResult)
    .values(measurementRow(tenant, seeded))
    .returning({ id: characteristicResult.id });
  if (!row) {
    throw new Error('the measurement was not stored');
  }
  return { seeded, id: row.id };
}

async function seedDefect(tx: AppDatabase, tenant: SeededTenant, number: string) {
  const seeded = await seedUnit(tx, tenant, number);
  const [row] = await tx
    .insert(defectRecord)
    .values(defectRow(tenant, seeded))
    .returning({ id: defectRecord.id });
  if (!row) {
    throw new Error('the defect was not stored');
  }
  return { seeded, id: row.id };
}

defineTenantIsolation({
  name: '#945 TC1 quality.inspection',
  schema: 'quality',
  table: 'inspection',
  ownership: 'branch',
  insertOwn: async (tx, tenant) => (await seedUnit(tx, tenant, 'ISO-1')).inspectionId,
  readById: async (tx, id) =>
    (await tx.select().from(inspection).where(eq(inspection.id, id)))[0] ?? null,
  updateById: async (tx, id) =>
    (
      await tx
        .update(inspection)
        .set({ state: 'finished' })
        .where(eq(inspection.id, id))
        .returning({ id: inspection.id })
    ).length,
  insertForeign: async (tx, _actor, victim) => {
    await seedUnit(tx, victim, 'ISO-2');
  },
});

defineTenantIsolation({
  name: '#945 TC1 quality.inspection_unit',
  schema: 'quality',
  table: 'inspection_unit',
  ownership: 'branch',
  insertOwn: async (tx, tenant) => (await seedUnit(tx, tenant, 'ISO-3')).unitId,
  readById: async (tx, id) =>
    (await tx.select().from(inspectionUnit).where(eq(inspectionUnit.id, id)))[0] ?? null,
  updateById: async (tx, id) =>
    (
      await tx
        .update(inspectionUnit)
        .set({ state: 'finished' })
        .where(eq(inspectionUnit.id, id))
        .returning({ id: inspectionUnit.id })
    ).length,
  insertForeign: async (tx, _actor, victim) => {
    await seedUnit(tx, victim, 'ISO-4');
  },
});

defineAppendOnlyTenantIsolation({
  name: '#945 TC2 quality.characteristic_result',
  schema: 'quality',
  table: 'characteristic_result',
  ownership: 'branch',
  insertOwn: async (tx, tenant) => (await seedMeasurement(tx, tenant, 'ISO-5')).id,
  readById: async (tx, id) =>
    (await tx.select().from(characteristicResult).where(eq(characteristicResult.id, id)))[0] ??
    null,
  attemptUpdateById: async (tx, id) =>
    tx.update(characteristicResult).set({ value: '99' }).where(eq(characteristicResult.id, id)),
  insertForeign: async (tx, _actor, victim) => {
    await seedMeasurement(tx, victim, 'ISO-6');
  },
});

defineAppendOnlyTenantIsolation({
  name: '#945 TC2 quality.defect_record',
  schema: 'quality',
  table: 'defect_record',
  ownership: 'branch',
  insertOwn: async (tx, tenant) => (await seedDefect(tx, tenant, 'ISO-7')).id,
  readById: async (tx, id) =>
    (await tx.select().from(defectRecord).where(eq(defectRecord.id, id)))[0] ?? null,
  attemptUpdateById: async (tx, id) =>
    tx.update(defectRecord).set({ severityClass: 'major' }).where(eq(defectRecord.id, id)),
  insertForeign: async (tx, _actor, victim) => {
    await seedDefect(tx, victim, 'ISO-8');
  },
});

defineAppendOnlyTenantIsolation({
  name: '#945 TC2 quality.result_void',
  schema: 'quality',
  table: 'result_void',
  ownership: 'branch',
  insertOwn: async (tx, tenant) => {
    const { seeded, id } = await seedMeasurement(tx, tenant, 'ISO-9');
    const [row] = await tx
      .insert(resultVoid)
      .values(voidRow(tenant, seeded, { characteristicResultId: id }))
      .returning({ id: resultVoid.id });
    if (!row) {
      throw new Error('the void was not stored');
    }
    return row.id;
  },
  readById: async (tx, id) =>
    (await tx.select().from(resultVoid).where(eq(resultVoid.id, id)))[0] ?? null,
  attemptUpdateById: async (tx, id) =>
    tx.update(resultVoid).set({ reason: 'changed' }).where(eq(resultVoid.id, id)),
  insertForeign: async (tx, _actor, victim) => {
    const { seeded, id } = await seedMeasurement(tx, victim, 'ISO-10');
    await tx.insert(resultVoid).values(voidRow(victim, seeded, { characteristicResultId: id }));
  },
});

describe('inspection tables', () => {
  beforeEach(async () => {
    await database.reset();
  });

  const clerk = () => home().users.corporate;
  const inClerkSession = <T>(run: (tx: AppDatabase) => Promise<T>) =>
    asUser(database, clerk(), run);

  it('#945 TC3 refuses a second inspection for one request', async () => {
    const seeded = await inClerkSession((tx) => seedUnit(tx, home(), 'ISO-11'));
    await expectPostgres(UNIQUE_VIOLATION, () =>
      inClerkSession((tx) =>
        tx.insert(inspection).values({
          ...stampInsert(stampFor(home())),
          branchId: seeded.branchId,
          requestId: seeded.requestId,
          standardCode: 'std_a',
          standardVersion: 1,
          packVersion: '1.0.0',
          methodKey: 'method_a',
          methodVersion: 1,
          minimumUnits: 1,
          paramsSnapshot: PARAMS,
          state: 'open',
          startedByName: 'Inspector A',
        }),
      ),
    );
  });

  it('#945 TC3 refuses a second unit for one stock key of an inspection', async () => {
    const seeded = await inClerkSession((tx) => seedUnit(tx, home(), 'ISO-12'));
    await expectPostgres(UNIQUE_VIOLATION, () =>
      inClerkSession((tx) =>
        tx.insert(inspectionUnit).values({
          ...stampInsert(stampFor(home())),
          branchId: seeded.branchId,
          inspectionId: seeded.inspectionId,
          requestId: seeded.requestId,
          stockKeyId: STOCK_KEY,
          label: 'HU-1 again',
          quantityValue: '1',
          quantityUnit: UNIT,
          position: 2,
          state: 'open',
        }),
      ),
    );
  });

  it('#945 TC4 refuses a void naming both line tables, or neither', async () => {
    const { seeded, id: resultId } = await inClerkSession((tx) =>
      seedMeasurement(tx, home(), 'ISO-14'),
    );
    const [defect] = await inClerkSession((tx) =>
      tx.insert(defectRecord).values(defectRow(home(), seeded)).returning({ id: defectRecord.id }),
    );
    if (!defect) {
      throw new Error('the defect was not stored');
    }
    await expectPostgres(CHECK_VIOLATION, () =>
      inClerkSession((tx) =>
        tx.insert(resultVoid).values(
          voidRow(home(), seeded, {
            characteristicResultId: resultId,
            defectRecordId: defect.id,
          }),
        ),
      ),
    );
    await expectPostgres(CHECK_VIOLATION, () =>
      inClerkSession((tx) => tx.insert(resultVoid).values(voidRow(home(), seeded, {}))),
    );
  });

  it('#945 TC4 refuses a second void for one line', async () => {
    const { seeded, id: resultId } = await inClerkSession((tx) =>
      seedMeasurement(tx, home(), 'ISO-15'),
    );
    const voidMeasurement = () =>
      inClerkSession((tx) =>
        tx.insert(resultVoid).values(voidRow(home(), seeded, { characteristicResultId: resultId })),
      );
    await voidMeasurement();
    await expectPostgres(UNIQUE_VIOLATION, voidMeasurement);

    const { seeded: other, id: defectId } = await inClerkSession((tx) =>
      seedDefect(tx, home(), 'ISO-16'),
    );
    const voidDefect = () =>
      inClerkSession((tx) =>
        tx.insert(resultVoid).values(voidRow(home(), other, { defectRecordId: defectId })),
      );
    await voidDefect();
    await expectPostgres(UNIQUE_VIOLATION, voidDefect);
  });

  it('#945 TC2 reads quantities back as six-decimal strings', async () => {
    const { id } = await inClerkSession((tx) => seedDefect(tx, home(), 'ISO-17'));
    const [row] = await inClerkSession((tx) =>
      tx.select().from(defectRecord).where(eq(defectRecord.id, id)),
    );
    expect(row).toMatchObject({ alongValue: '2.000000', alongUnit: UNIT });
  });
});
