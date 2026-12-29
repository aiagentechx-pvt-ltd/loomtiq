import { uuidv7 } from '@loomtiq/db';
import { countingDatabase, type CountingDatabase, type SeededTenant } from '@loomtiq/testing';
import { readUnitLastResults } from '../../application/read-unit-last-results';
import type { QualityReader } from '../../application/read-worklist';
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

function unitRequest(handlingUnitCode: string) {
  const stockKeyId = uuidv7();
  return requestBody({
    sourceDocument: {
      module: 'purchasing',
      type: 'goods_receipt',
      id: `GR-${stockKeyId}`,
      lineId: 'L-1',
    },
    stockKeyId: null,
    stockKeys: [{ stockKeyId, handlingUnitCode, quantity: { value: '10', unit: UNIT } }],
    lot: { lotCode: handlingUnitCode, quantity: { value: '10', unit: UNIT }, units: [] },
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

describe('the last inspection result of a handling unit', () => {
  let counting: CountingDatabase;

  beforeAll(() => {
    counting = countingDatabase(database.appUrl, 2);
  });

  afterAll(async () => {
    await counting.end();
  });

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
    async function statementsFor(handlingUnitCodes: readonly string[]) {
      counting.reset();
      await readUnitLastResults({ ...readerOn(), db: counting.db }, { handlingUnitCodes });
      return counting.statements();
    }

    expect(await statementsFor(codes)).toBe(await statementsFor(['ROLL-1']));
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
