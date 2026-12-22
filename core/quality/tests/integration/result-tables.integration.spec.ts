import { eq } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import {
  asUser,
  defineAppendOnlyTenantIsolation,
  expectPostgres,
  type SeededTenant,
} from '@loomtiq/testing';
import { stampInsert } from '@loomtiq/write';
import { dispositionLine, lotResult, resultMeasure, unitResult } from '../../infra/result-schema';
import { disposition } from '../../infra/schema';
import { seedUnit, STOCK_KEY, UNIT, type SeededUnit } from './inspection-fixtures';
import { database, home, stampFor } from './request-fixtures';

const UNIQUE_VIOLATION = '23505';
const CHECK_VIOLATION = '23514';

function unitResultRow(tenant: SeededTenant, seeded: SeededUnit) {
  return {
    ...stampInsert(stampFor(tenant)),
    branchId: seeded.branchId,
    unitId: seeded.unitId,
    verdict: 'pass',
    grade: 'grade_a',
    finishedByName: 'Inspector A',
  };
}

function lotResultRow(tenant: SeededTenant, seeded: SeededUnit) {
  return {
    ...stampInsert(stampFor(tenant)),
    branchId: seeded.branchId,
    inspectionId: seeded.inspectionId,
    verdict: 'pass',
    grade: null,
    unitsInspected: 1,
    finishedByName: 'Inspector A',
  };
}

function measureRow(
  tenant: SeededTenant,
  seeded: SeededUnit,
  owner: { unitResultId?: string; lotResultId?: string },
) {
  return {
    ...stampInsert(stampFor(tenant)),
    branchId: seeded.branchId,
    ...owner,
    code: 'measure_a',
    value: '12.5',
    unit: UNIT,
    decimals: 1,
    limitValue: '40',
  };
}

function dispositionRow(tenant: SeededTenant, seeded: SeededUnit, action: string) {
  return {
    ...stampInsert(stampFor(tenant)),
    branchId: seeded.branchId,
    requestId: seeded.requestId,
    action,
    state: 'recorded',
    decidedByName: 'Inspector A',
  };
}

function lineRow(tenant: SeededTenant, seeded: SeededUnit, dispositionId: string) {
  return {
    ...stampInsert(stampFor(tenant)),
    branchId: seeded.branchId,
    dispositionId,
    stockKeyId: STOCK_KEY,
    handlingUnitCode: 'HU-1',
    action: 'release',
    quantityValue: '1',
    quantityUnit: UNIT,
  };
}

async function seedUnitResult(tx: AppDatabase, tenant: SeededTenant, number: string) {
  const seeded = await seedUnit(tx, tenant, number);
  const [row] = await tx
    .insert(unitResult)
    .values(unitResultRow(tenant, seeded))
    .returning({ id: unitResult.id });
  if (!row) {
    throw new Error('the unit result was not stored');
  }
  return { seeded, id: row.id };
}

async function seedLotResult(tx: AppDatabase, tenant: SeededTenant, number: string) {
  const seeded = await seedUnit(tx, tenant, number);
  const [row] = await tx
    .insert(lotResult)
    .values(lotResultRow(tenant, seeded))
    .returning({ id: lotResult.id });
  if (!row) {
    throw new Error('the lot result was not stored');
  }
  return { seeded, id: row.id };
}

async function seedMeasure(tx: AppDatabase, tenant: SeededTenant, number: string) {
  const { seeded, id: unitResultId } = await seedUnitResult(tx, tenant, number);
  const [row] = await tx
    .insert(resultMeasure)
    .values(measureRow(tenant, seeded, { unitResultId }))
    .returning({ id: resultMeasure.id });
  if (!row) {
    throw new Error('the measure was not stored');
  }
  return row.id;
}

async function seedDisposition(
  tx: AppDatabase,
  tenant: SeededTenant,
  decision: { number: string; action: string },
) {
  const seeded = await seedUnit(tx, tenant, decision.number);
  const [row] = await tx
    .insert(disposition)
    .values(dispositionRow(tenant, seeded, decision.action))
    .returning({ id: disposition.id });
  if (!row) {
    throw new Error('the disposition was not stored');
  }
  return { seeded, id: row.id };
}

async function seedLine(tx: AppDatabase, tenant: SeededTenant, number: string) {
  const { seeded, id: dispositionId } = await seedDisposition(tx, tenant, {
    number,
    action: 'release',
  });
  const [row] = await tx
    .insert(dispositionLine)
    .values(lineRow(tenant, seeded, dispositionId))
    .returning({ id: dispositionLine.id });
  if (!row) {
    throw new Error('the disposition line was not stored');
  }
  return row.id;
}

defineAppendOnlyTenantIsolation({
  name: '#948 TC1 quality.unit_result',
  schema: 'quality',
  table: 'unit_result',
  ownership: 'branch',
  insertOwn: async (tx, tenant) => (await seedUnitResult(tx, tenant, 'RES-1')).id,
  readById: async (tx, id) =>
    (await tx.select().from(unitResult).where(eq(unitResult.id, id)))[0] ?? null,
  attemptUpdateById: async (tx, id) =>
    tx.update(unitResult).set({ verdict: 'fail' }).where(eq(unitResult.id, id)),
  insertForeign: async (tx, _actor, victim) => {
    await seedUnitResult(tx, victim, 'RES-2');
  },
});

defineAppendOnlyTenantIsolation({
  name: '#948 TC1 quality.lot_result',
  schema: 'quality',
  table: 'lot_result',
  ownership: 'branch',
  insertOwn: async (tx, tenant) => (await seedLotResult(tx, tenant, 'RES-3')).id,
  readById: async (tx, id) =>
    (await tx.select().from(lotResult).where(eq(lotResult.id, id)))[0] ?? null,
  attemptUpdateById: async (tx, id) =>
    tx.update(lotResult).set({ verdict: 'fail' }).where(eq(lotResult.id, id)),
  insertForeign: async (tx, _actor, victim) => {
    await seedLotResult(tx, victim, 'RES-4');
  },
});

defineAppendOnlyTenantIsolation({
  name: '#948 TC1 quality.result_measure',
  schema: 'quality',
  table: 'result_measure',
  ownership: 'branch',
  insertOwn: async (tx, tenant) => seedMeasure(tx, tenant, 'RES-5'),
  readById: async (tx, id) =>
    (await tx.select().from(resultMeasure).where(eq(resultMeasure.id, id)))[0] ?? null,
  attemptUpdateById: async (tx, id) =>
    tx.update(resultMeasure).set({ value: '99' }).where(eq(resultMeasure.id, id)),
  insertForeign: async (tx, _actor, victim) => {
    await seedMeasure(tx, victim, 'RES-6');
  },
});

defineAppendOnlyTenantIsolation({
  name: '#948 TC1 quality.disposition_line',
  schema: 'quality',
  table: 'disposition_line',
  ownership: 'branch',
  insertOwn: async (tx, tenant) => seedLine(tx, tenant, 'RES-7'),
  readById: async (tx, id) =>
    (await tx.select().from(dispositionLine).where(eq(dispositionLine.id, id)))[0] ?? null,
  attemptUpdateById: async (tx, id) =>
    tx.update(dispositionLine).set({ action: 'reject' }).where(eq(dispositionLine.id, id)),
  insertForeign: async (tx, _actor, victim) => {
    await seedLine(tx, victim, 'RES-8');
  },
});

describe('result tables', () => {
  beforeEach(async () => {
    await database.reset();
  });

  const clerk = () => home().users.corporate;
  const inClerkSession = <T>(run: (tx: AppDatabase) => Promise<T>) =>
    asUser(database, clerk(), run);

  it('#948 TC2 refuses a second result for one unit', async () => {
    const { seeded } = await inClerkSession((tx) => seedUnitResult(tx, home(), 'RES-9'));
    await expectPostgres(UNIQUE_VIOLATION, () =>
      inClerkSession((tx) => tx.insert(unitResult).values(unitResultRow(home(), seeded))),
    );
  });

  it('#948 TC2 refuses a second lot result for one inspection', async () => {
    const { seeded } = await inClerkSession((tx) => seedLotResult(tx, home(), 'RES-10'));
    await expectPostgres(UNIQUE_VIOLATION, () =>
      inClerkSession((tx) => tx.insert(lotResult).values(lotResultRow(home(), seeded))),
    );
  });

  it('#948 TC2 refuses a measure naming both owners, or neither', async () => {
    const { seeded, id: unitResultId } = await inClerkSession((tx) =>
      seedUnitResult(tx, home(), 'RES-11'),
    );
    const [lot] = await inClerkSession((tx) =>
      tx.insert(lotResult).values(lotResultRow(home(), seeded)).returning({ id: lotResult.id }),
    );
    if (!lot) {
      throw new Error('the lot result was not stored');
    }
    await expectPostgres(CHECK_VIOLATION, () =>
      inClerkSession((tx) =>
        tx
          .insert(resultMeasure)
          .values(measureRow(home(), seeded, { unitResultId, lotResultId: lot.id })),
      ),
    );
    await expectPostgres(CHECK_VIOLATION, () =>
      inClerkSession((tx) => tx.insert(resultMeasure).values(measureRow(home(), seeded, {}))),
    );
  });

  it('#948 TC2 refuses a second line for one stock key of a decision', async () => {
    const { seeded, id: dispositionId } = await inClerkSession((tx) =>
      seedDisposition(tx, home(), { number: 'RES-12', action: 'release' }),
    );
    const addLine = () =>
      inClerkSession((tx) =>
        tx.insert(dispositionLine).values(lineRow(home(), seeded, dispositionId)),
      );
    await addLine();
    await expectPostgres(UNIQUE_VIOLATION, addLine);
  });

  it('#948 TC2 reads measures and line quantities back as six-decimal strings', async () => {
    const measureId = await inClerkSession((tx) => seedMeasure(tx, home(), 'RES-13'));
    const lineId = await inClerkSession((tx) => seedLine(tx, home(), 'RES-14'));
    const [measure] = await inClerkSession((tx) =>
      tx.select().from(resultMeasure).where(eq(resultMeasure.id, measureId)),
    );
    const [line] = await inClerkSession((tx) =>
      tx.select().from(dispositionLine).where(eq(dispositionLine.id, lineId)),
    );
    expect(measure).toMatchObject({ value: '12.500000', limitValue: '40.000000', decimals: 1 });
    expect(line).toMatchObject({ quantityValue: '1.000000', quantityUnit: UNIT });
  });

  it('#948 TC3 stores a partial release and refuses an action the table does not know', async () => {
    const { id } = await inClerkSession((tx) =>
      seedDisposition(tx, home(), { number: 'RES-15', action: 'partial_release' }),
    );
    const [stored] = await inClerkSession((tx) =>
      tx.select({ action: disposition.action }).from(disposition).where(eq(disposition.id, id)),
    );
    expect(stored).toEqual({ action: 'partial_release' });
    await expectPostgres(CHECK_VIOLATION, () =>
      inClerkSession((tx) =>
        seedDisposition(tx, home(), { number: 'RES-16', action: 'use_as_is' }),
      ),
    );
  });
});
