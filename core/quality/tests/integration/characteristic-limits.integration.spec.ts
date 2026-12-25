import { captureErrors, inspectionRunSchema, type InspectionRun } from '@loomtiq/contracts';
import { asUser } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import { uuidv7 } from '@loomtiq/db';
import { asc, eq } from 'drizzle-orm';
import {
  characteristicLimitsMethod,
  createScoringRegistry,
  readInspectionRun,
  recordResultCommand,
  startInspectionCommand,
  type QualityPorts,
} from '../../index';
import { inspectionUnit } from '../../infra/schema';
import { capture, clerk, refusalBody, resultBody } from './capture-fixtures';
import {
  finishInspection,
  finishInspectionBody,
  finishUnit,
  finishUnitBody,
} from './finish-fixtures';
import {
  branchOf,
  callerOf,
  createSeries,
  createUnitRequest,
  database,
  home,
  ports,
} from './request-fixtures';
import { catalogue, standardA, STARTER_GRANTED } from './start-inspection-fixtures';

const scoringMethods = createScoringRegistry();
scoringMethods.register(characteristicLimitsMethod);

const standard = {
  ...standardA,
  characteristics: [
    { code: 'length', label: 'Length', unit: 'MTR', required: true },
    { code: 'content', label: 'Content', unit: 'SET', required: false },
  ],
  measures: [
    { code: 'length', label: 'Length', decimals: 2 },
    { code: 'units_failed', label: 'Failed units', decimals: 0 },
  ],
  scoringMethodKey: characteristicLimitsMethod.key,
};

const limitPorts: Required<Pick<QualityPorts, 'standards' | 'defectCatalogue' | 'scoringMethods'>> =
  {
    standards: () => [
      {
        standard,
        parameters: {
          characteristics: [
            { code: 'length', unit: 'MTR', min: '12', max: '13', tolerance: '0.25', decimals: 2 },
          ],
        },
      },
    ],
    defectCatalogue: () => catalogue,
    scoringMethods,
  };

const record = (body: unknown) =>
  capture((branchId) => recordResultCommand({ branchId, ports: limitPorts }), body);

/** Starts an inspection of a three-unit lot; the unit ids are in label order. */
async function startLimitsRun(): Promise<{ requestId: string; unitIds: readonly string[] }> {
  const { requestId } = await createUnitRequest(clerk());
  await executeCommand(
    await callerOf(clerk(), STARTER_GRANTED),
    startInspectionCommand({ branchId: branchOf(home(), 0).id, ports: limitPorts }),
    {
      commandId: uuidv7(),
      businessDate: '2026-12-22',
      requestId,
      expectedRequestVersion: 1,
      standardCode: standard.code,
    },
  );
  const units = await asUser(database, clerk(), (tx) =>
    tx
      .select({ id: inspectionUnit.id })
      .from(inspectionUnit)
      .where(eq(inspectionUnit.requestId, requestId))
      .orderBy(asc(inspectionUnit.position)),
  );
  return { requestId, unitIds: units.map((unit) => unit.id) };
}

async function readRun(requestId: string): Promise<InspectionRun> {
  const { tenantId, id, assignment } = clerk();
  const reader = {
    db: database.app,
    auth: { tenantId, userId: id, assignment },
    resolver: database.resolver,
    branchId: branchOf(home(), 0).id,
    ports: { ...ports, ...limitPorts },
  };
  return inspectionRunSchema.parse(await readInspectionRun(reader, requestId));
}

describe('an inspection scored by characteristic_limits', () => {
  beforeEach(async () => {
    await database.reset();
    await createSeries(clerk(), branchOf(home(), 0).companyId);
  });

  it('#1391 TC14 stores each unit figure with its limit, and one failed unit fails the lot', async () => {
    const { requestId, unitIds } = await startLimitsRun();
    const [soundUnit = '', failedUnit = ''] = unitIds;
    await record(resultBody(soundUnit, { value: { value: '1250', unit: 'CMT' } }));
    await record(resultBody(failedUnit, { value: { value: '13.26', unit: 'MTR' } }));

    await finishUnit(finishUnitBody(soundUnit), limitPorts);
    await finishUnit(finishUnitBody(failedUnit), limitPorts);
    await finishInspection(finishInspectionBody(requestId), limitPorts);

    const run = await readRun(requestId);
    expect(run.units.slice(0, 2).map((unit) => unit.score)).toMatchObject([
      { verdict: 'pass', measures: [{ code: 'length', value: '12.500000', limit: '13.250000' }] },
      { verdict: 'fail', measures: [{ code: 'length', value: '13.260000', limit: '13.250000' }] },
    ]);
    expect(run.lotResult).toMatchObject({
      verdict: 'fail',
      measures: [{ code: 'units_failed', value: '1.000000', limit: '0.000000' }],
    });
  });

  it('#1391 TC15 refuses a reading that does not convert to the unit of its characteristic', async () => {
    const { requestId, unitIds } = await startLimitsRun();
    const [unitId = ''] = unitIds;
    const inPieces = resultBody(unitId, {
      characteristicCode: 'content',
      value: { value: '4', unit: 'H87' },
    });

    expect(await refusalBody(record(inPieces))).toMatchObject({
      code: captureErrors.characteristicUnitInvalid.code,
      fields: [{ field: 'value.unit' }],
    });
    expect((await readRun(requestId)).units[0]?.score).toBeNull();
  });

  it('#1391 TC15 accepts a reading in the unit of its characteristic when that unit has no factor', async () => {
    const { unitIds } = await startLimitsRun();
    const [unitId = ''] = unitIds;
    const inSets = resultBody(unitId, {
      characteristicCode: 'content',
      value: { value: '4', unit: 'SET' },
    });

    await expect(record(inSets)).resolves.toBeDefined();
  });
});
