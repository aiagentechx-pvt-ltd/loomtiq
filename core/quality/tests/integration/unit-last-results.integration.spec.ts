import { uuidv7 } from '@loomtiq/db';
import { asUser, countingDatabase, type SeededTenant } from '@loomtiq/testing';
import { readUnitLastResults } from '../../application/read-unit-last-results';
import type { QualityReader } from '../../application/read-worklist';
import { unitResult } from '../../infra/result-schema';
import { findNewestUnitResults } from '../../infra/unit-result-queries';
import { clerk } from './capture-fixtures';
import {
  captureUnit,
  finishPorts,
  finishUnit,
  finishUnitBody,
  startRunOf,
} from './finish-fixtures';
import {
  branchOf,
  create,
  createSeries,
  database,
  home,
  ports,
  requestBody,
} from './request-fixtures';

const UNIT = 'MTR';
const MOST_CODES = 50;

function readerOn(onBranch: 0 | 1 = 0, tenant: SeededTenant = home()): QualityReader {
  const { tenantId, id: userId, assignment } = tenant.users.corporate;
  return {
    db: database.app,
    auth: { tenantId, userId, assignment },
    resolver: database.resolver,
    branchId: branchOf(home(), onBranch).id,
    ports: { ...ports, ...finishPorts() },
  };
}

function unitRequest(...handlingUnitCodes: readonly [string, ...string[]]) {
  const [lotCode] = handlingUnitCodes;
  return requestBody({
    sourceDocument: {
      module: 'purchasing',
      type: 'goods_receipt',
      id: `GR-${uuidv7()}`,
      lineId: 'L-1',
    },
    stockKeyId: null,
    stockKeys: handlingUnitCodes.map((handlingUnitCode) => ({
      stockKeyId: uuidv7(),
      handlingUnitCode,
      quantity: { value: '10', unit: UNIT },
    })),
    lot: {
      lotCode,
      quantity: { value: String(10 * handlingUnitCodes.length), unit: UNIT },
      units: [],
    },
  });
}

async function finishedUnit(handlingUnitCode: string, defects: number) {
  const { data: created } = await create(clerk(), unitRequest(handlingUnitCode));
  const { units } = await startRunOf(created.requestId, { minimumUnits: 1 });
  const [unit] = units;
  if (!unit) {
    throw new Error(`the inspection of ${handlingUnitCode} has no unit`);
  }
  await captureUnit(unit.id, defects);
  await finishUnit(finishUnitBody(unit.id), finishPorts({ minimumUnits: 1 }));
  return created.requestId;
}

/** Starts an inspection of these units and stores a result for each, finished at this instant. */
async function storeResults(
  handlingUnitCodes: readonly [string, ...string[]],
  result: { grade: string; finishedAt: Date },
) {
  const { data: created } = await create(clerk(), unitRequest(...handlingUnitCodes));
  const { units } = await startRunOf(created.requestId, { minimumUnits: 1 });
  const { tenantId, id: userId } = clerk();
  await asUser(database, clerk(), (tx) =>
    tx.insert(unitResult).values(
      units.map((unit) => ({
        tenantId,
        branchId: branchOf(home(), 0).id,
        unitId: unit.id,
        verdict: 'pass',
        grade: result.grade,
        finishedByName: 'Inspector',
        createdBy: userId,
        createdAt: result.finishedAt,
        updatedBy: userId,
        updatedAt: result.finishedAt,
        version: 1,
      })),
    ),
  );
}

describe('the last inspection result of a handling unit', () => {
  beforeEach(async () => {
    await database.reset();
    await createSeries(clerk(), branchOf(home(), 0).companyId);
  });

  it('#1824 TC1 gives the newest result', async () => {
    await finishedUnit('ROLL-9', 0);
    await finishedUnit('ROLL-9', 1);

    const found = await readUnitLastResults(readerOn(), { handlingUnitCodes: 'ROLL-9' });

    expect(found.units).toHaveLength(1);
    expect(found.units[0]).toMatchObject({
      handlingUnitCode: 'ROLL-9',
      verdict: 'fail',
      grade: null,
      measures: [{ code: 'score', label: 'Score', decimals: 1, value: '1.500000' }],
    });
  });

  it('#1824 TC2 reads many units at once', async () => {
    await finishedUnit('ROLL-1', 0);
    const codes = Array.from({ length: 50 }, (_, index) => `ROLL-${String(index + 1)}`);
    const counting = countingDatabase(database.appUrl, 2);
    const statementsFor = async (handlingUnitCodes: readonly string[]) => {
      counting.reset();
      await readUnitLastResults({ ...readerOn(), db: counting.db }, { handlingUnitCodes });
      return counting.statements();
    };
    try {
      expect(await statementsFor(codes)).toBe(await statementsFor(['ROLL-1']));
    } finally {
      await counting.end();
    }
  });

  it('#2354 TC2 takes the result that finished last, not the one with the newest id', async () => {
    await storeResults(['ROLL-9'], {
      grade: 'finished last',
      finishedAt: new Date('2026-12-22T10:00:00Z'),
    });
    await storeResults(['ROLL-9'], {
      grade: 'finished first',
      finishedAt: new Date('2026-12-22T09:00:00Z'),
    });

    const found = await readUnitLastResults(readerOn(), { handlingUnitCodes: 'ROLL-9' });

    expect(found.units.map((unit) => unit.grade)).toEqual(['finished last']);
  });

  it('#2354 TC2 takes the newest id of two results that finished at the same instant', async () => {
    const finishedAt = new Date('2026-12-22T10:00:00Z');
    await storeResults(['ROLL-9'], { grade: 'older id', finishedAt });
    await storeResults(['ROLL-9'], { grade: 'newer id', finishedAt });

    const found = await readUnitLastResults(readerOn(), { handlingUnitCodes: 'ROLL-9' });

    expect(found.units.map((unit) => unit.grade)).toEqual(['newer id']);
  });

  it('#2354 TC3 answers the most codes at once in one statement, one row per code', async () => {
    const rest = Array.from({ length: MOST_CODES - 1 }, (_, index) => `ROLL-${String(index + 2)}`);
    const codes = ['ROLL-1', ...rest] as const;
    await storeResults(codes, { grade: 'first', finishedAt: new Date('2026-12-22T09:00:00Z') });
    await storeResults(codes, { grade: 'last', finishedAt: new Date('2026-12-22T10:00:00Z') });

    const counting = countingDatabase(database.appUrl, 2);
    try {
      const rows = await asUser({ ...database, app: counting.db }, clerk(), async (tx) => {
        counting.reset();
        const newest = await findNewestUnitResults(tx, branchOf(home(), 0).id, codes);
        expect(counting.statements()).toBe(1);
        return newest;
      });

      expect(rows.map((row) => row.handlingUnitCode).sort()).toEqual([...codes].sort());
      expect(rows.every((row) => row.grade === 'last')).toBe(true);
    } finally {
      await counting.end();
    }
  });

  it('#1824 TC3 leaves out what it cannot give', async () => {
    await finishedUnit('ROLL-1', 0);
    const { data: created } = await create(clerk(), unitRequest('ROLL-OPEN'));
    await startRunOf(created.requestId, { minimumUnits: 1 });

    const found = await readUnitLastResults(readerOn(), {
      handlingUnitCodes: ['ROLL-1', 'ROLL-OPEN', 'ROLL-MISSING'],
    });
    const otherBranch = await readUnitLastResults(readerOn(1), { handlingUnitCodes: 'ROLL-1' });

    expect(found.units.map((unit) => unit.handlingUnitCode)).toEqual(['ROLL-1']);
    expect(otherBranch.units).toEqual([]);
  });
});
