import type { SamplingPlan } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { countingDatabase, type CountingDatabase } from '@loomtiq/testing';
import { captureUnit, finishUnit, finishUnitBody } from './finish-fixtures';
import { create, database, requestBody } from './request-fixtures';
import {
  clerk,
  createLotsRequest,
  findingOf,
  portsWithPlan,
  readRun,
  removalPorts,
  resetForSampling,
  sampleRowsOf,
  startBody,
  startWith,
  takeOutOfSample,
  tenPercentPlan,
  unitCode,
  unitsOf,
} from './start-sample-fixtures';

const raisingPlan: SamplingPlan = {
  ...tenPercentPlan,
  onUnitFail: { action: 'raise', raisedPercentage: '15' },
};
const oneLot = [{ lotCode: 'LOT-A', unitCount: 40 }];

describe('reading an inspection run with its sample', () => {
  let counting: CountingDatabase;

  beforeAll(() => {
    counting = countingDatabase(database.appUrl, 2);
  });

  afterAll(async () => {
    await counting.end();
  });

  beforeEach(resetForSampling);

  async function startOn(
    plan: SamplingPlan | null,
    lots: Parameters<typeof createLotsRequest>[0] = oneLot,
    extra: Parameters<typeof portsWithPlan>[1] = {},
  ): Promise<string> {
    const requestId = await createLotsRequest(lots);
    await startWith(portsWithPlan(plan, extra), startBody(requestId));
    return requestId;
  }

  /** Inspects and finishes a unit; the fake method fails one that has a defect. */
  async function finishOne(
    unitId: string,
    { defects = 0, piecesChecked }: { defects?: number; piecesChecked?: number } = {},
  ) {
    await captureUnit(unitId, defects);
    await finishUnit(finishUnitBody(unitId, { piecesChecked }));
  }

  async function originsOf(requestId: string) {
    const { units } = await readRun(requestId);
    return units.map((unit) => unit.sampleOrigin);
  }

  it('#2057 TC1 shows the sample, and why each unit is in it', async () => {
    const requestId = await startOn({ ...raisingPlan, flaggedUnitsJoin: true }, oneLot, {
      receivingFindings: async () => [findingOf(unitCode('LOT-A', 2))],
    });
    const rows = await sampleRowsOf(requestId);
    const planned = rows.filter((row) => row.origin === 'plan');
    await finishOne(planned[0]?.inspectionUnitId ?? '', { defects: 1 });
    const sampled = new Set((await sampleRowsOf(requestId)).map((row) => row.inspectionUnitId));
    const outside = (await unitsOf(requestId)).find((unit) => !sampled.has(unit.id));
    await captureUnit(outside?.id ?? '');
    const { sample } = await readRun(requestId);
    expect(sample?.plan).toMatchObject({ method: 'percentage', percentage: '10', minimum: 4 });
    expect(sample).toMatchObject({
      method: 'percentage',
      basis: 'units',
      selection: 'systematic',
      lotSize: 40,
      unitsInSample: 8,
      unitsFinished: 1,
    });
    const origins = await originsOf(requestId);
    expect(new Set(origins)).toEqual(new Set(['plan', 'flag', 'failed_unit', 'inspector', null]));
  });

  it('#2057 TC2 shows who took a unit out and why, and does not count it', async () => {
    const requestId = await startOn({ ...tenPercentPlan, minimum: 40 });
    const [taken = ''] = (await sampleRowsOf(requestId)).map((row) => row.inspectionUnitId);
    await takeOutOfSample(taken);
    const { sample, units } = await readRun(requestId, removalPorts);
    expect(sample?.unitsInSample).toBe(39);
    const removal = {
      reasonCode: 'damaged',
      reason: 'Damaged',
      recordedBy: expect.stringMatching(/./),
      recordedAt: expect.stringMatching(/Z$/),
    };
    expect(units.find((unit) => unit.inspectionUnitId === taken)).toMatchObject({
      sampleOrigin: null,
      removal,
    });
    const withoutReasons = await readRun(requestId);
    expect(
      withoutReasons.units.find((unit) => unit.inspectionUnitId === taken)?.removal?.reason,
    ).toBe('damaged');
  });

  it.each(['systematic', 'manual'] as const)(
    '#2057 TC3 shows the larger target after a failed unit of a %s plan',
    async (selection) => {
      const requestId = await startOn({ ...raisingPlan, selection });
      expect((await readRun(requestId)).sample).toMatchObject({ raised: false, targetSize: 4 });
      const sampled = (await sampleRowsOf(requestId)).map((row) => row.inspectionUnitId);
      const units = (await unitsOf(requestId)).map((unit) => unit.id);
      await finishOne(sampled[0] ?? units[0] ?? '', { defects: 1 });
      expect((await readRun(requestId)).sample).toMatchObject({ raised: true, targetSize: 6 });
    },
  );

  it('#2057 TC4 says that the plan was skipped', async () => {
    const { data: created } = await create(clerk(), requestBody({ stockKeyId: uuidv7() }));
    await startWith(portsWithPlan(tenPercentPlan), startBody(created.requestId));
    expect((await readRun(created.requestId)).sample).toMatchObject({ skipped: true, lots: [] });
    expect(await originsOf(created.requestId)).toEqual([null]);
  });

  it('#2057 TC5 has no sample without a plan', async () => {
    const requestId = await startOn(null, [{ lotCode: 'LOT-A', unitCount: 2 }]);
    expect((await readRun(requestId)).sample).toBeNull();
    expect(await originsOf(requestId)).toEqual([null, null]);
  });

  it('#2057 TC6 adds up the pieces checked', async () => {
    const lot = { lotCode: 'LOT-A', quantity: { value: '60', unit: 'H87' }, units: [] };
    const stockKeys = ['CARTON-1', 'CARTON-2'].map((handlingUnitCode) => ({
      stockKeyId: uuidv7(),
      handlingUnitCode,
      quantity: { value: '30', unit: 'H87' },
    }));
    const { data: created } = await create(
      clerk(),
      requestBody({ stockKeyId: null, stockKeys, lot }),
    );
    const plan: SamplingPlan = { ...tenPercentPlan, basis: 'pieces', selection: 'manual' };
    await startWith(portsWithPlan(plan), startBody(created.requestId));
    const [first, second] = await unitsOf(created.requestId);
    await finishOne(first?.id ?? '', { piecesChecked: 4 });
    await finishOne(second?.id ?? '', { piecesChecked: 7 });
    const { sample, units } = await readRun(created.requestId);
    expect(sample).toMatchObject({ basis: 'pieces', piecesChecked: 11, targetSize: 6 });
    expect(units.map((unit) => unit.piecesChecked)).toEqual([4, 7]);
  });

  it('#2057 TC7 lists each lot, and shows the lot of each unit', async () => {
    const requestId = await startOn(tenPercentPlan, [
      { lotCode: 'LOT-A', unitCount: 5 },
      { lotCode: 'LOT-B', unitCount: 50 },
    ]);
    const { sample, units } = await readRun(requestId);
    expect(sample).toMatchObject({ targetSize: 9, lotSize: 55 });
    expect(sample?.lots).toEqual([
      { lotCode: 'LOT-A', lotSize: 5, targetSize: 4 },
      { lotCode: 'LOT-B', lotSize: 50, targetSize: 5 },
    ]);
    expect(units.filter((unit) => unit.lotCode === 'LOT-B')).toHaveLength(50);
  });

  it('#2057 TC8 reads 40 units with the statements of 4', async () => {
    async function statementsFor(unitCount: number) {
      const lineId = `L-${unitCount}`;
      const requestId = await createLotsRequest([{ lotCode: 'LOT-A', unitCount }], {
        sourceDocument: { module: 'purchasing', type: 'goods_receipt', id: 'GR-1', lineId },
      });
      await startWith(portsWithPlan(tenPercentPlan), startBody(requestId));
      counting.reset();
      await readRun(requestId, {}, counting.db);
      return counting.statements();
    }
    expect(await statementsFor(40)).toBe(await statementsFor(4));
  });
});
