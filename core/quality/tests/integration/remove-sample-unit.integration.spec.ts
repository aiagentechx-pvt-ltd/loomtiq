import { captureErrors, sampleErrors, type SamplingPlan } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser } from '@loomtiq/testing';
import { removeSampleUnitCommand } from '../../application/remove-sample-unit';
import { inspectionSampleUnit } from '../../infra/schema';
import { readInspectionSetup } from '../../index';
import {
  auditedEntityIds,
  capture,
  finish,
  record,
  refusalBody,
  resultBody,
  voidBody,
  voidLine,
} from './capture-fixtures';
import { database } from './request-fixtures';
import { catalogue, startPorts } from './start-inspection-fixtures';
import {
  clerk,
  createLotsRequest,
  portsWithPlan,
  resetForSampling,
  sampleRowsOf,
  startBody,
  startWith,
  storedInspection,
  tenPercentPlan,
  unitsOf,
} from './start-sample-fixtures';

const damaged = { code: 'damaged', label: 'Damaged' };
const ports = { defectCatalogue: () => ({ ...catalogue, unitRemovalReasons: [damaged] }) };

function removalBody(inspectionUnitId: string, overrides: Record<string, unknown> = {}) {
  return { commandId: uuidv7(), inspectionUnitId, reasonCode: damaged.code, ...overrides };
}

const takeOut = (
  body: unknown,
  options?: Parameters<typeof capture>[2],
  removalPorts: Parameters<typeof removeSampleUnitCommand>[0]['ports'] = ports,
) =>
  capture((branchId) => removeSampleUnitCommand({ branchId, ports: removalPorts }), body, options);

describe('taking a unit out of the sample', () => {
  beforeEach(resetForSampling);

  async function startOn(plan: SamplingPlan, unitCount = 40) {
    const requestId = await createLotsRequest([{ lotCode: 'LOT-A', unitCount }]);
    await startWith(portsWithPlan(plan), startBody(requestId));
    return requestId;
  }

  /** The units of the sample now, by the place they have in the inspection. */
  async function currentSample(requestId: string) {
    const rows = await sampleRowsOf(requestId);
    const takenOut = new Set(
      rows.filter((row) => row.entry === 'taken_out').map((row) => row.inspectionUnitId),
    );
    return rows.filter((row) => !takenOut.has(row.inspectionUnitId));
  }

  async function firstOfSample(requestId: string) {
    const [first] = await currentSample(requestId);
    if (!first) {
      throw new Error('the sample is empty');
    }
    return first;
  }

  /** Adds a unit by hand, as another way into the sample would have stored it. */
  async function join(requestId: string, position: number, origin: 'flag' | 'inspector') {
    const run = await storedInspection(requestId);
    const units = await unitsOf(requestId);
    const unit = units.find((candidate) => candidate.position === position);
    if (!run || !unit) {
      throw new Error(`no unit at place ${position}`);
    }
    await asUser(database, clerk(), (tx) =>
      tx.insert(inspectionSampleUnit).values({
        tenantId: run.tenantId,
        createdBy: run.createdBy,
        updatedBy: run.updatedBy,
        branchId: run.branchId,
        inspectionId: run.id,
        inspectionUnitId: unit.id,
        entry: 'joined',
        origin,
      }),
    );
    return unit;
  }

  it('#2052 TC1 stores the removal and joins the next unit by the rule of the plan', async () => {
    const requestId = await startOn(tenPercentPlan);
    const first = await firstOfSample(requestId);
    const { data: removed } = await takeOut(removalBody(first.inspectionUnitId));
    const rows = await sampleRowsOf(requestId);
    expect(rows.filter((row) => row.inspectionUnitId === first.inspectionUnitId)).toEqual([
      expect.objectContaining({ entry: 'joined', origin: 'plan' }),
      expect.objectContaining({ entry: 'taken_out', origin: null, lotCode: 'LOT-A' }),
    ]);
    const replacement = rows.find((row) => row.inspectionUnitId === removed.replacementUnitId);
    expect(replacement).toMatchObject({
      entry: 'joined',
      origin: 'plan',
      lotCode: 'LOT-A',
      position: first.position + 1,
    });
    expect(await currentSample(requestId)).toHaveLength(4);
    expect(await auditedEntityIds('inspection_sample_unit')).toHaveLength(2);
  });

  it('#2052 TC2 joins no other unit for one the inspector added', async () => {
    const requestId = await startOn({ ...tenPercentPlan, selection: 'manual' });
    const unit = await join(requestId, 7, 'inspector');
    const { data: removed } = await takeOut(removalBody(unit.id));
    expect(removed.replacementUnitId).toBeNull();
    expect(await currentSample(requestId)).toEqual([]);
  });

  it('#2052 TC3 refuses a unit that has a line, a voided one too', async () => {
    const requestId = await startOn(tenPercentPlan);
    const { inspectionUnitId, label } = await firstOfSample(requestId);
    const { data: recorded } = await record(resultBody(inspectionUnitId));
    const refusal = {
      code: sampleErrors.unitHasResult.code,
      fields: [
        { field: 'inspectionUnitId', message: `${sampleErrors.unitHasResult.message} ${label}` },
      ],
    };
    expect(await refusalBody(takeOut(removalBody(inspectionUnitId)))).toMatchObject(refusal);
    await voidLine(voidBody(inspectionUnitId, recorded.lineId ?? ''));
    expect(await refusalBody(takeOut(removalBody(inspectionUnitId)))).toMatchObject(refusal);
  });

  it('#2052 TC3 refuses a finished unit', async () => {
    const { inspectionUnitId } = await firstOfSample(await startOn(tenPercentPlan));
    await finish('unit', inspectionUnitId);
    expect(await refusalBody(takeOut(removalBody(inspectionUnitId)))).toMatchObject({
      code: sampleErrors.unitHasResult.code,
    });
  });

  it('#2052 TC4 refuses a flagged unit, one outside the sample and one already taken out', async () => {
    const requestId = await startOn({ ...tenPercentPlan, selection: 'manual' });
    const flagged = await join(requestId, 3, 'flag');
    const added = await join(requestId, 4, 'inspector');
    const outside = (await unitsOf(requestId))[0];
    await takeOut(removalBody(added.id));
    const codeFor = async (unitId: string) => refusalBody(takeOut(removalBody(unitId)));
    expect(await codeFor(flagged.id)).toMatchObject({ code: sampleErrors.unitJoinedByRule.code });
    expect(await codeFor(outside?.id ?? '')).toMatchObject({
      code: sampleErrors.unitNotInSample.code,
    });
    expect(await codeFor(added.id)).toMatchObject({
      code: sampleErrors.unitRemovedFromSample.code,
    });
  });

  it('#2052 TC5 refuses a reason the pack does not list, or any when it lists none', async () => {
    const requestId = await startOn(tenPercentPlan);
    const { inspectionUnitId } = await firstOfSample(requestId);
    const refusal = {
      code: sampleErrors.removalReasonUnknown.code,
      fields: [{ field: 'reasonCode', message: sampleErrors.removalReasonUnknown.message }],
    };
    const unknown = takeOut(removalBody(inspectionUnitId, { reasonCode: 'lost' }));
    expect(await refusalBody(unknown)).toMatchObject(refusal);
    const noneListed = takeOut(removalBody(inspectionUnitId), undefined, startPorts);
    expect(await refusalBody(noneListed)).toMatchObject(refusal);
    expect(await currentSample(requestId)).toHaveLength(4);
  });

  it('#2052 TC6 makes the sample smaller when no unit is left to take the place', async () => {
    const requestId = await startOn(tenPercentPlan, 4);
    const { inspectionUnitId } = await firstOfSample(requestId);
    const { data: removed } = await takeOut(removalBody(inspectionUnitId));
    expect(removed.replacementUnitId).toBeNull();
    expect(await currentSample(requestId)).toHaveLength(3);
  });

  it('#2052 TC7 refuses a finished inspection, and does not find a unit of another branch', async () => {
    const requestId = await startOn(tenPercentPlan);
    const { inspectionUnitId } = await firstOfSample(requestId);
    await expect(takeOut(removalBody(inspectionUnitId), { branchIndex: 1 })).rejects.toMatchObject({
      code: 'WRITE-002',
    });
    await finish('inspection', requestId);
    expect(await refusalBody(takeOut(removalBody(inspectionUnitId)))).toMatchObject({
      code: captureErrors.inspectionNotOpen.code,
    });
  });

  it('#2052 TC8 is stored once when the command is sent again', async () => {
    const requestId = await startOn(tenPercentPlan);
    const body = removalBody((await firstOfSample(requestId)).inspectionUnitId);
    const first = await takeOut(body);
    const second = await takeOut(body);
    expect(second.data).toEqual(first.data);
    expect(await sampleRowsOf(requestId)).toHaveLength(6);
  });

  it('#2052 TC9 gives two removals at once a replacement each', async () => {
    const requestId = await startOn({ ...tenPercentPlan, selection: 'random' });
    const [first, second] = await currentSample(requestId);
    const removals = await Promise.all(
      [first, second].map((row) => takeOut(removalBody(row?.inspectionUnitId ?? ''))),
    );
    const replacements = new Set(removals.map((removal) => removal.data.replacementUnitId));
    expect(replacements.size).toBe(2);
    expect(await currentSample(requestId)).toHaveLength(4);
  });

  it('#2052 TC10 needs the permission to record inspections', async () => {
    const { inspectionUnitId } = await firstOfSample(await startOn(tenPercentPlan));
    const granted = new Set(['quality.inspection.view']);
    await expect(takeOut(removalBody(inspectionUnitId), { granted })).rejects.toMatchObject({
      code: 'AUTH-005',
    });
  });

  it('#2052 TC11 has its reasons in the setup read, and none when the pack lists none', () => {
    expect(readInspectionSetup({ ...startPorts, ...ports }).unitRemovalReasons).toEqual([damaged]);
    expect(readInspectionSetup(startPorts).unitRemovalReasons).toEqual([]);
  });
});
