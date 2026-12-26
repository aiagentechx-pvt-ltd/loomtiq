import { eq } from 'drizzle-orm';
import type { SamplingPlan } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser } from '@loomtiq/testing';
import { samplingSnapshotText } from '../../domain';
import { inspection } from '../../infra/schema';
import { captureUnit, finishUnit, finishUnitBody } from './finish-fixtures';
import { create, database, requestBody } from './request-fixtures';
import {
  clerk,
  createLotsRequest,
  portsWithPlan,
  resetForSampling,
  sampleRowsOf,
  snapshotOf,
  startBody,
  startWith,
  takeOutOfSample,
  tenPercentPlan,
  unitsOf,
} from './start-sample-fixtures';

const raisingPlan: SamplingPlan = {
  ...tenPercentPlan,
  onUnitFail: { action: 'raise', raisedPercentage: '30' },
};
const oneLot = [{ lotCode: 'LOT-A', unitCount: 40 }];

describe('the sample after a failed unit', () => {
  beforeEach(resetForSampling);

  async function startOn(plan: SamplingPlan | null, lots = oneLot) {
    const requestId = await createLotsRequest(lots);
    await startWith(portsWithPlan(plan), startBody(requestId));
    const sample = (await sampleRowsOf(requestId)).map((row) => row.inspectionUnitId);
    return { requestId, sample };
  }

  /** Finishes a unit; the fake method fails one that has a defect. */
  async function finishWith(verdict: 'pass' | 'fail', unitId: string) {
    await captureUnit(unitId, verdict === 'fail' ? 1 : 0);
    const body = finishUnitBody(unitId);
    await finishUnit(body);
    return body;
  }

  async function addedAfterFailure(requestId: string) {
    return (await sampleRowsOf(requestId)).filter((row) => row.origin === 'failed_unit');
  }

  it('#2054 TC1 grows to the raised percentage with units that are not in it or taken out', async () => {
    const { requestId, sample } = await startOn(raisingPlan);
    const [failed = '', takenOut = ''] = sample;
    await takeOutOfSample(takenOut);
    const known = (await sampleRowsOf(requestId)).map((row) => row.inspectionUnitId);
    await finishWith('fail', failed);
    const added = (await addedAfterFailure(requestId)).map((row) => row.inspectionUnitId);
    expect(added).toHaveLength(8);
    expect(added.filter((unitId) => known.includes(unitId))).toEqual([]);
  });

  it('#2054 TC2 grows once, whatever fails later', async () => {
    const { requestId, sample } = await startOn(raisingPlan);
    await finishWith('fail', sample[0] ?? '');
    await finishWith('fail', sample[1] ?? '');
    expect(await addedAfterFailure(requestId)).toHaveLength(8);
  });

  it('#2054 TC3 takes every unit when the plan says so', async () => {
    const { requestId, sample } = await startOn({
      ...tenPercentPlan,
      onUnitFail: { action: 'all' },
    });
    await finishWith('fail', sample[0] ?? '');
    expect(await sampleRowsOf(requestId)).toHaveLength(40);
    expect(await addedAfterFailure(requestId)).toHaveLength(36);
  });

  it('#2054 TC4 stays as it is when the plan does nothing after a failure', async () => {
    const { requestId, sample } = await startOn(tenPercentPlan);
    await finishWith('fail', sample[0] ?? '');
    expect(await sampleRowsOf(requestId)).toHaveLength(4);
  });

  it('#2054 TC4 stays as it is when the unit passes', async () => {
    const { requestId, sample } = await startOn(raisingPlan);
    await finishWith('pass', sample[0] ?? '');
    expect(await sampleRowsOf(requestId)).toHaveLength(4);
  });

  it('#2054 TC5 takes no unit by itself when the inspector picks', async () => {
    const { requestId } = await startOn({ ...raisingPlan, selection: 'manual' });
    const [unit] = await unitsOf(requestId);
    await finishWith('fail', unit?.id ?? '');
    expect((await sampleRowsOf(requestId)).map((row) => row.origin)).toEqual(['inspector']);
  });

  it('#2054 TC6 takes all that are left when there are too few', async () => {
    const { requestId, sample } = await startOn(
      { ...raisingPlan, onUnitFail: { action: 'raise', raisedPercentage: '100' } },
      [{ lotCode: 'LOT-A', unitCount: 6 }],
    );
    await takeOutOfSample(sample[1] ?? '');
    await finishWith('fail', sample[0] ?? '');
    expect(await addedAfterFailure(requestId)).toHaveLength(1);
  });

  it('#2054 TC7 grows each lot to its own count', async () => {
    const { requestId, sample } = await startOn(raisingPlan, [
      { lotCode: 'LOT-A', unitCount: 20 },
      { lotCode: 'LOT-B', unitCount: 30 },
    ]);
    await finishWith('fail', sample[0] ?? '');
    const lotCodes = (await addedAfterFailure(requestId)).map((row) => row.lotCode);
    expect(lotCodes.filter((code) => code === 'LOT-A')).toHaveLength(2);
    expect(lotCodes.filter((code) => code === 'LOT-B')).toHaveLength(5);
  });

  it('#2054 TC8 never grows in a further round', async () => {
    const { requestId, sample } = await startOn(raisingPlan);
    const samplingSnapshot = samplingSnapshotText({
      ...(await snapshotOf(requestId)),
      round: 2,
      furtherUnits: 4,
    });
    await asUser(database, clerk(), (tx) =>
      tx.update(inspection).set({ samplingSnapshot }).where(eq(inspection.requestId, requestId)),
    );
    await finishWith('fail', sample[0] ?? '');
    expect(await addedAfterFailure(requestId)).toEqual([]);
  });

  it('#2054 TC9 grows once when the finish is sent again', async () => {
    const { requestId, sample } = await startOn(raisingPlan);
    const body = await finishWith('fail', sample[0] ?? '');
    await finishUnit(body);
    expect(await addedAfterFailure(requestId)).toHaveLength(8);
  });

  it('#2054 TC10 has nothing to grow without a plan', async () => {
    const { requestId } = await startOn(null);
    const [unit] = await unitsOf(requestId);
    await finishWith('fail', unit?.id ?? '');
    expect(await sampleRowsOf(requestId)).toEqual([]);
  });

  it('#2054 TC10 has nothing to grow when the plan was skipped', async () => {
    const { data: created } = await create(clerk(), requestBody({ stockKeyId: uuidv7() }));
    await startWith(portsWithPlan(raisingPlan), startBody(created.requestId));
    const [unit] = await unitsOf(created.requestId);
    await finishWith('fail', unit?.id ?? '');
    expect(await sampleRowsOf(created.requestId)).toEqual([]);
  });

  it('#2054 TC11 grows once when two units fail at the same moment', async () => {
    const { requestId, sample } = await startOn(raisingPlan);
    const failing = sample.slice(0, 2);
    for (const unitId of failing) {
      await captureUnit(unitId, 1);
    }
    await Promise.all(failing.map((unitId) => finishUnit(finishUnitBody(unitId))));
    expect(await addedAfterFailure(requestId)).toHaveLength(8);
  });
});
