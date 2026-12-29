import { asc, eq } from 'drizzle-orm';
import { sampleErrors, type SamplingPlan } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser } from '@loomtiq/testing';
import { characteristicResult, inspectionUnit } from '../../infra/schema';
import {
  auditedEntityIds,
  defectBody,
  record,
  recordDefect,
  refusalBody,
  resultBody,
  voidBody,
  voidLine,
} from './capture-fixtures';
import { finishUnit, finishUnitBody } from './finish-fixtures';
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

describe('working on a unit of an inspection with a sample', () => {
  beforeEach(resetForSampling);

  /** Starts on 40 units; returns a unit the system picked and one it did not. */
  async function startOn(plan: SamplingPlan | null) {
    const requestId = await createLotsRequest([{ lotCode: 'LOT-A', unitCount: 40 }]);
    await startWith(portsWithPlan(plan), startBody(requestId));
    const picked = (await sampleRowsOf(requestId)).map((row) => row.inspectionUnitId);
    const outside = (await unitsOf(requestId)).find((unit) => !picked.includes(unit.id));
    return { requestId, pickedId: picked[0] ?? '', outsideId: outside?.id ?? '' };
  }

  async function rowsOfUnit(requestId: string, unitId: string) {
    return (await sampleRowsOf(requestId)).filter((row) => row.inspectionUnitId === unitId);
  }

  const joinedByInspector = expect.objectContaining({
    entry: 'joined',
    origin: 'inspector',
    lotCode: 'LOT-A',
  });

  it('#2053 TC1 adds a unit the plan did not pick, once', async () => {
    const { requestId, outsideId } = await startOn(tenPercentPlan);
    await record(resultBody(outsideId));
    await recordDefect(defectBody(outsideId));
    expect(await rowsOfUnit(requestId, outsideId)).toEqual([joinedByInspector]);
    expect(await auditedEntityIds('inspection_sample_unit')).toHaveLength(1);
  });

  it('#2053 TC2 adds no row for a unit of the sample', async () => {
    const { requestId, pickedId } = await startOn(tenPercentPlan);
    await record(resultBody(pickedId));
    expect(await sampleRowsOf(requestId)).toHaveLength(4);
  });

  it('#2053 TC3 is refused for a unit taken out, and stores nothing', async () => {
    const { pickedId } = await startOn(tenPercentPlan);
    await takeOutOfSample(pickedId);
    const refusal = { code: sampleErrors.unitRemovedFromSample.code };
    expect(await refusalBody(record(resultBody(pickedId)))).toMatchObject(refusal);
    expect(await refusalBody(recordDefect(defectBody(pickedId)))).toMatchObject(refusal);
    expect(await refusalBody(finishUnit(finishUnitBody(pickedId)))).toMatchObject(refusal);
    const lines = await asUser(database, clerk(), (tx) => tx.select().from(characteristicResult));
    expect(lines).toEqual([]);
  });

  it('#2053 TC4 stores no row for an inspection with no plan', async () => {
    const { requestId, outsideId } = await startOn(null);
    await record(resultBody(outsideId));
    expect(await sampleRowsOf(requestId)).toEqual([]);
  });

  it('#2053 TC4 stores no row when the plan was skipped', async () => {
    const { data: created } = await create(clerk(), requestBody({ stockKeyId: uuidv7() }));
    await startWith(portsWithPlan(tenPercentPlan), startBody(created.requestId));
    const [unit] = await asUser(database, clerk(), (tx) =>
      tx
        .select({ id: inspectionUnit.id })
        .from(inspectionUnit)
        .where(eq(inspectionUnit.requestId, created.requestId))
        .orderBy(asc(inspectionUnit.position)),
    );
    await record(resultBody(unit?.id ?? ''));
    expect(await sampleRowsOf(created.requestId)).toEqual([]);
  });

  it('#2053 TC5 adds the first unit when the inspector picks', async () => {
    const { requestId, outsideId } = await startOn({ ...tenPercentPlan, selection: 'manual' });
    await record(resultBody(outsideId));
    expect(await sampleRowsOf(requestId)).toEqual([joinedByInspector]);
  });

  it('#2053 TC6 adds it once when the command is sent again', async () => {
    const { requestId, outsideId } = await startOn(tenPercentPlan);
    const body = resultBody(outsideId);
    await record(body);
    await record(body);
    expect(await rowsOfUnit(requestId, outsideId)).toHaveLength(1);
  });

  it('#2053 TC7 adds nothing when a line is voided', async () => {
    const { requestId, pickedId } = await startOn(tenPercentPlan);
    const { data: recorded } = await record(resultBody(pickedId));
    await voidLine(voidBody(pickedId, recorded.lineId ?? ''));
    expect(await sampleRowsOf(requestId)).toHaveLength(4);
  });
});
