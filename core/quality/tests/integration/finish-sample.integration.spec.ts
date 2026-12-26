import { eq } from 'drizzle-orm';
import { captureErrors, sampleErrors, type SamplingPlan } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser } from '@loomtiq/testing';
import { samplingSnapshotText } from '../../domain';
import { lotResult } from '../../infra/result-schema';
import { inspection } from '../../infra/schema';
import { refusalBody } from './capture-fixtures';
import {
  captureUnit,
  finishInspection,
  finishInspectionBody,
  finishUnit,
  finishUnitBody,
} from './finish-fixtures';
import { create, database, requestBody } from './request-fixtures';
import {
  clerk,
  createLotsRequest,
  portsWithPlan,
  resetForSampling,
  sampleRowsOf,
  startBody,
  startWith,
  takeOutOfSample,
  tenPercentPlan,
  unitsOf,
} from './start-sample-fixtures';

const manualPlan: SamplingPlan = { ...tenPercentPlan, selection: 'manual' };

describe('finishing an inspection with a sample', () => {
  beforeEach(resetForSampling);

  async function startOn(plan: SamplingPlan | null, lots = [{ lotCode: 'LOT-A', unitCount: 40 }]) {
    const requestId = await createLotsRequest(lots);
    await startWith(portsWithPlan(plan), startBody(requestId));
    const sample = (await sampleRowsOf(requestId)).map((row) => row.inspectionUnitId);
    const unitIds = (await unitsOf(requestId)).map((unit) => unit.id);
    return { requestId, sample, unitIds };
  }

  /** Inspects and finishes each unit; the fake method fails one that has a defect. */
  async function finishUnits(unitIds: readonly string[], defects = 0) {
    for (const unitId of unitIds) {
      await captureUnit(unitId, defects);
      await finishUnit(finishUnitBody(unitId));
    }
  }

  const finishLot = (requestId: string) => finishInspection(finishInspectionBody(requestId));

  function notFinished(...missing: string[]) {
    const { code, message } = sampleErrors.sampleNotFinished;
    return {
      code,
      fields: [{ field: 'requestId', message: [message, ...missing].join(' ') }],
    };
  }

  async function unitsInspected(requestId: string) {
    const [found] = await asUser(database, clerk(), (tx) =>
      tx
        .select({ units: lotResult.unitsInspected })
        .from(lotResult)
        .innerJoin(inspection, eq(inspection.id, lotResult.inspectionId))
        .where(eq(inspection.requestId, requestId)),
    );
    return found?.units;
  }

  it('#2055 TC1 TC7 waits for every unit of the sample, and for no other', async () => {
    const { requestId, sample } = await startOn(tenPercentPlan);
    await finishUnits(sample.slice(0, 3));
    const lastLabel = (await sampleRowsOf(requestId))[3]?.label ?? '';
    expect(await refusalBody(finishLot(requestId))).toMatchObject(notFinished(lastLabel));
    await finishUnits(sample.slice(3));
    await finishLot(requestId);
    expect(await unitsInspected(requestId)).toBe(4);
  });

  it('#2055 TC2 needs the replacement and not the unit taken out', async () => {
    const { requestId, sample } = await startOn(tenPercentPlan);
    const { data: removed } = await takeOutOfSample(sample[0] ?? '');
    await finishUnits(sample.slice(1));
    expect(await refusalBody(finishLot(requestId))).toMatchObject({
      code: sampleErrors.sampleNotFinished.code,
    });
    await finishUnits([removed.replacementUnitId ?? '']);
    await finishLot(requestId);
    expect(await unitsInspected(requestId)).toBe(4);
  });

  it('#2055 TC3 needs the count of the plan when the inspector picks', async () => {
    const { requestId, unitIds } = await startOn(manualPlan);
    await finishUnits(unitIds.slice(0, 3));
    expect(await refusalBody(finishLot(requestId))).toMatchObject(notFinished('LOT-A: 3 of 4'));
    await finishUnits(unitIds.slice(3, 4));
    await finishLot(requestId);
    expect(await unitsInspected(requestId)).toBe(4);
  });

  it('#2055 TC3 needs the count in every lot when the inspector picks', async () => {
    const { requestId, unitIds } = await startOn(manualPlan, [
      { lotCode: 'LOT-A', unitCount: 8 },
      { lotCode: 'LOT-B', unitCount: 8 },
    ]);
    await finishUnits(unitIds.slice(0, 8));
    expect(await refusalBody(finishLot(requestId))).toMatchObject(notFinished('LOT-B: 0 of 4'));
  });

  it('#2055 TC4 needs the units added after a failed one', async () => {
    const { requestId, sample } = await startOn({
      ...tenPercentPlan,
      minimum: 1,
      onUnitFail: { action: 'raise', raisedPercentage: '15' },
    });
    await finishUnits(sample.slice(0, 1), 1);
    await finishUnits(sample.slice(1));
    const added = (await sampleRowsOf(requestId)).filter((row) => row.origin === 'failed_unit');
    expect(added).toHaveLength(2);
    expect(await refusalBody(finishLot(requestId))).toMatchObject(
      notFinished(...added.map((row) => row.label)),
    );
    await finishUnits(added.map((row) => row.inspectionUnitId));
    await finishLot(requestId);
    expect(await unitsInspected(requestId)).toBe(6);
  });

  it('#2055 TC4 needs the raised count when the inspector picks', async () => {
    const { requestId, unitIds } = await startOn({
      ...manualPlan,
      onUnitFail: { action: 'raise', raisedPercentage: '15' },
    });
    await finishUnits(unitIds.slice(0, 1), 1);
    await finishUnits(unitIds.slice(1, 4));
    expect(await refusalBody(finishLot(requestId))).toMatchObject(notFinished('LOT-A: 4 of 6'));
  });

  it('#2055 TC5 keeps the minimum of the standard when there is no plan', async () => {
    const { requestId, unitIds } = await startOn(null);
    await finishUnits(unitIds.slice(0, 1));
    expect(await refusalBody(finishLot(requestId))).toMatchObject({
      code: captureErrors.tooFewUnits.code,
    });
    await finishUnits(unitIds.slice(1, 2));
    await finishLot(requestId);
    expect(await unitsInspected(requestId)).toBe(2);
  });

  it('#2055 TC6 keeps the minimum of the standard when the plan was skipped', async () => {
    const { data: created } = await create(clerk(), requestBody({ stockKeyId: uuidv7() }));
    await startWith(portsWithPlan(tenPercentPlan), startBody(created.requestId));
    await finishUnits((await unitsOf(created.requestId)).map((unit) => unit.id));
    expect(await refusalBody(finishLot(created.requestId))).toMatchObject({
      code: captureErrors.tooFewUnits.code,
    });
  });

  it('#2055 TC8 names a unit that was started before it names the sample', async () => {
    const { requestId, sample } = await startOn(tenPercentPlan);
    await captureUnit(sample[0] ?? '');
    expect(await refusalBody(finishLot(requestId))).toMatchObject({
      code: captureErrors.unitNotFinished.code,
    });
  });

  it('#2055 TC9 needs the units a further round was asked for', async () => {
    const { requestId, unitIds } = await startOn(null);
    const samplingSnapshot = samplingSnapshotText({
      plan: null,
      round: 2,
      furtherUnits: 3,
      skipped: false,
      lots: [{ lotCode: null, lotSize: 40, targetSize: 3 }],
      tableRow: null,
    });
    await asUser(database, clerk(), (tx) =>
      tx.update(inspection).set({ samplingSnapshot }).where(eq(inspection.requestId, requestId)),
    );
    await finishUnits(unitIds.slice(0, 2));
    expect(await refusalBody(finishLot(requestId))).toMatchObject(notFinished('2 of 3'));
    await finishUnits(unitIds.slice(2, 3));
    await finishLot(requestId);
    expect(await unitsInspected(requestId)).toBe(3);
  });
});
