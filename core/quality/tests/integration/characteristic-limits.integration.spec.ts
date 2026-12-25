import { inspectionRunSchema, type InspectionRun } from '@loomtiq/contracts';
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
import { capture, clerk, resultBody } from './capture-fixtures';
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

const standard = {
  ...standardA,
  measures: [
    { code: 'length', label: 'Length', decimals: 2 },
    { code: 'units_failed', label: 'Failed units', decimals: 0 },
    { code: 'units_within_tolerance', label: 'Units within tolerance', decimals: 0 },
  ],
  scoringMethodKey: characteristicLimitsMethod.key,
};

const limitPorts: Required<Pick<QualityPorts, 'standards' | 'defectCatalogue' | 'scoringMethods'>> =
  {
    standards: () => [
      {
        standard,
        parameters: {
          resultDecimals: 2,
          characteristics: { length: { unit: 'MTR', min: '12', max: '13', tolerance: '0.25' } },
        },
      },
    ],
    defectCatalogue: () => catalogue,
    scoringMethods: createScoringRegistry(),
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

  it('#1400 TC1 a run judged by its limits stores unit and lot measures with their limits and the lot verdict', async () => {
    const { requestId, unitIds } = await startLimitsRun();
    const [soundUnit = '', failedUnit = ''] = unitIds;
    await record(resultBody(soundUnit, { value: { value: '1250', unit: 'CMT' } }));
    await record(resultBody(failedUnit, { value: { value: '13.26', unit: 'MTR' } }));

    await finishUnit(finishUnitBody(soundUnit), limitPorts);
    await finishUnit(finishUnitBody(failedUnit), limitPorts);
    await finishInspection(finishInspectionBody(requestId), limitPorts);

    const run = await readRun(requestId);
    const failedFigure = { code: 'length', value: '13.260000', limit: '13.000000' };
    expect(run.units.slice(0, 2).map((unit) => unit.score)).toMatchObject([
      { verdict: 'pass', measures: [{ code: 'length', value: '12.500000', limit: null }] },
      { verdict: 'fail', measures: [failedFigure] },
    ]);
    expect(run.lotResult?.verdict).toBe('fail');
    expect(run.lotResult?.measures).toHaveLength(3);
    expect(run.lotResult?.measures).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'units_failed', value: '1.000000', limit: null }),
        expect.objectContaining({ code: 'units_within_tolerance', value: '0.000000', limit: null }),
        expect.objectContaining(failedFigure),
      ]),
    );
  });
});
