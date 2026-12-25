import {
  inspectionRunSchema,
  worklistPageSchema,
  type InspectionRun,
  type InspectionUnitView,
} from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, countingDatabase, type CountingDatabase } from '@loomtiq/testing';
import { executeCommand, stampInsert } from '@loomtiq/write';
import { createScoringRegistry, startInspectionCommand } from '../../index';
import { readInspectionRun } from '../../application/read-inspection-run';
import { readWorklist, type QualityReader } from '../../application/read-worklist';
import { resultMeasure, unitResult } from '../../infra/result-schema';
import {
  clerk,
  defectBody,
  finish,
  record,
  recordDefect,
  resultBody,
  voidBody,
  voidLine,
} from './capture-fixtures';
import {
  captureUnit,
  finishPorts,
  finishUnit,
  finishUnitBody,
  startRun,
  startRunOf,
} from './finish-fixtures';
import {
  branchOf,
  callerOf,
  createSeries,
  createUnitRequest,
  database,
  home,
  ports,
  stampFor,
} from './request-fixtures';
import { standardA, STARTER_GRANTED } from './start-inspection-fixtures';

const MANY_UNITS = 40;
const FEW_UNITS = 3;
/** What one run read sends, session settings included. Raise it only for a query the read needs. */
const RUN_READ_STATEMENTS = 9;

/** The sample standard with its second characteristic required too, to try a unit that lacks one. */
const bothRequired = {
  ...standardA,
  characteristics: [
    { code: 'length', label: 'Length', unit: 'MTR', required: true },
    { code: 'pieces', label: 'Pieces', unit: 'H87', required: true },
  ],
};

const readPorts = {
  ...ports,
  ...finishPorts(),
  standards: () => [{ standard: bothRequired, parameters: {} }],
};

function piecesBody(unitId: string) {
  return resultBody(unitId, { characteristicCode: 'pieces', value: { value: '2', unit: 'H87' } });
}

describe('inspection run read', () => {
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

  function readerOf(overrides: Partial<QualityReader> = {}): QualityReader {
    const user = clerk();
    return {
      db: database.app,
      auth: { tenantId: user.tenantId, userId: user.id, assignment: user.assignment },
      resolver: database.resolver,
      branchId: branchOf(home(), 0).id,
      ports: readPorts,
      ...overrides,
    };
  }

  async function readRun(requestId: string, overrides: Partial<QualityReader> = {}) {
    return inspectionRunSchema.parse(await readInspectionRun(readerOf(overrides), requestId));
  }

  function unitOf(run: InspectionRun, label: string): InspectionUnitView {
    const found = run.units.find((unit) => unit.label === label);
    if (!found) {
      throw new Error(`the run has no unit ${label}`);
    }
    return found;
  }

  /** Starts an inspection on a standard scored by core's `characteristic_limits`, and gives the ports it needs. */
  async function startWithCharacteristicLimits() {
    const { requestId } = await createUnitRequest(clerk());
    const limitsPorts = {
      ...readPorts,
      scoringMethods: createScoringRegistry(),
      standards: () => [
        {
          standard: { ...standardA, scoringMethodKey: 'characteristic_limits' },
          parameters: { resultDecimals: 1, characteristics: { length: { unit: 'MTR', min: '1' } } },
        },
      ],
    };
    await executeCommand(
      await callerOf(clerk(), STARTER_GRANTED),
      startInspectionCommand({ branchId: branchOf(home(), 0).id, ports: limitsPorts }),
      {
        commandId: uuidv7(),
        businessDate: '2026-12-22',
        requestId,
        expectedRequestVersion: 1,
        standardCode: standardA.code,
      },
    );
    return { requestId, limitsPorts };
  }

  async function startWithUnits(count: number, line: string) {
    const stockKeys = Array.from({ length: count }, (_, index) => ({
      stockKeyId: uuidv7(),
      handlingUnitCode: `HU-${String(index + 1).padStart(3, '0')}`,
      quantity: { value: '1', unit: 'MTR' },
    }));
    const { requestId } = await createUnitRequest(clerk(), {
      sourceDocument: { module: 'purchasing', type: 'goods_receipt', id: 'GR-1', lineId: line },
      lot: { lotCode: `LOT-${line}`, quantity: { value: String(count), unit: 'MTR' }, units: [] },
      stockKeys,
    });
    await startRunOf(requestId);
    return requestId;
  }

  it('#950 TC1 an open unit with both measurements is scored now and the score is live', async () => {
    const { requestId, units } = await startRun();
    const [first] = units;
    if (!first) {
      throw new Error('the run has no unit');
    }
    await captureUnit(first.id, 1);
    await record(piecesBody(first.id));
    const run = await readRun(requestId);
    const unit = unitOf(run, first.label);
    // A unit request's units each carry their stock key, which a decision names per unit.
    expect(unit.stockKeyId).toEqual(expect.any(String));
    expect(unit.scoreIsLive).toBe(true);
    expect(unit.missingCharacteristics).toEqual([]);
    expect(unit.score).toEqual({
      verdict: 'fail',
      grade: null,
      measures: [{ code: 'score', value: '1.5', unit: null, decimals: 1, limit: null }],
    });
    expect(unit.measurements.map((line) => line.characteristicCode).sort()).toEqual([
      'length',
      'pieces',
    ]);
    expect(unit.defects).toHaveLength(1);
    expect(run).toMatchObject({
      requestId,
      requestVersion: 2,
      requestState: 'in_progress',
      state: 'open',
      lotResult: null,
      standard: { code: standardA.code, version: 2, minimumUnits: 2 },
    });
    expect(run.units).toHaveLength(FEW_UNITS);
  });

  it('#1222 TC17 an open unit shows the limit its figure is judged against', async () => {
    const { requestId, units } = await startRun({ limit: '16' });
    const [first] = units;
    if (!first) {
      throw new Error('the run has no unit');
    }
    await captureUnit(first.id);
    await record(piecesBody(first.id));
    const unit = unitOf(await readRun(requestId), first.label);
    expect(unit.score?.measures).toMatchObject([{ code: 'score', limit: '16' }]);
  });

  it('#950 TC2 an open unit missing a required measurement has no score and names it', async () => {
    const { requestId, units } = await startRun();
    const [first] = units;
    if (!first) {
      throw new Error('the run has no unit');
    }
    await captureUnit(first.id);
    const unit = unitOf(await readRun(requestId), first.label);
    expect(unit.score).toBeNull();
    expect(unit.scoreIsLive).toBe(true);
    expect(unit.missingCharacteristics).toEqual(['pieces']);
  });

  it('#950 TC3 a finished unit returns its stored score and measures with their limit', async () => {
    const { requestId, units } = await startRun();
    const [first, second] = units;
    if (!first || !second) {
      throw new Error('the run has fewer than two units');
    }
    await captureUnit(first.id, 1);
    await finishUnit(finishUnitBody(first.id));
    const resultId = uuidv7();
    await asUser(database, clerk(), async (tx) => {
      const stamp = stampInsert(stampFor(home()));
      const branchId = branchOf(home(), 0).id;
      await tx.insert(unitResult).values({
        ...stamp,
        id: resultId,
        branchId,
        unitId: second.id,
        verdict: 'pass',
        grade: 'grade_a',
        finishedByName: 'Inspector A',
      });
      await tx.insert(resultMeasure).values({
        ...stamp,
        branchId,
        unitResultId: resultId,
        code: 'score',
        value: '12.5',
        unit: 'MTR',
        decimals: 1,
        limitValue: '40',
      });
    });
    await finish('unit', second.id);
    const run = await readRun(requestId);
    expect(unitOf(run, first.label)).toMatchObject({
      state: 'finished',
      scoreIsLive: false,
      missingCharacteristics: [],
      score: {
        verdict: 'fail',
        grade: null,
        measures: [{ code: 'score', value: '1.500000', unit: null, decimals: 1, limit: null }],
      },
    });
    expect(unitOf(run, second.label)).toMatchObject({
      state: 'finished',
      scoreIsLive: false,
      score: {
        verdict: 'pass',
        grade: 'grade_a',
        measures: [
          { code: 'score', value: '12.500000', unit: 'MTR', decimals: 1, limit: '40.000000' },
        ],
      },
    });
  });

  it('#950 TC4 a voided line does not appear in the lines', async () => {
    const { requestId, units } = await startRun();
    const [first] = units;
    if (!first) {
      throw new Error('the run has no unit');
    }
    const { data: measured } = await record(resultBody(first.id));
    const { data: found } = await recordDefect(defectBody(first.id));
    const { data: kept } = await record(piecesBody(first.id));
    await voidLine(voidBody(first.id, measured.lineId ?? ''));
    await voidLine(voidBody(first.id, found.lineId ?? '', { lineKind: 'defect' }));
    const unit = unitOf(await readRun(requestId), first.label);
    expect(unit.measurements.map((line) => line.lineId)).toEqual([kept.lineId]);
    expect(unit.defects).toEqual([]);
    expect(unit.missingCharacteristics).toEqual(['length']);
  });

  it('#950 TC5 a run of 40 units is read with the statements of a run of 3', async () => {
    const small = await startWithUnits(FEW_UNITS, 'L-SMALL');
    const large = await startWithUnits(MANY_UNITS, 'L-LARGE');
    const countingReader = { db: counting.db };
    async function statementsOf(requestId: string, expectedUnits: number) {
      counting.reset();
      const run = await readRun(requestId, countingReader);
      expect(run.units).toHaveLength(expectedUnits);
      return counting.statements();
    }
    const forSmall = await statementsOf(small, FEW_UNITS);
    expect(await statementsOf(large, MANY_UNITS)).toBe(forSmall);
  });

  it('#1439 TC1 the run names the scoring method of its standard', async () => {
    const { requestId } = await startRun();
    const { standard } = await readRun(requestId);
    expect(standard.scoringMethodKey).toBe('method_a');
  });

  it('#1439 TC2 the run names the core method of a standard judged by characteristic limits', async () => {
    const { requestId, limitsPorts } = await startWithCharacteristicLimits();
    const { standard } = await readRun(requestId, { ports: limitsPorts });
    expect(standard.scoringMethodKey).toBe('characteristic_limits');
  });

  it('#1439 TC3 naming the method takes no statement of its own', async () => {
    const { requestId } = await startRun();
    counting.reset();
    await readRun(requestId, { db: counting.db });
    expect(counting.statements()).toBe(RUN_READ_STATEMENTS);
  });

  it('#950 TC6 worklist rows with an inspection carry its progress, read in one grouped statement', async () => {
    const { requestId, units } = await startRun();
    const [first] = units;
    if (!first) {
      throw new Error('the run has no unit');
    }
    await captureUnit(first.id);
    await finishUnit(finishUnitBody(first.id));
    const { requestId: plainId } = await createUnitRequest(clerk(), {
      sourceDocument: { module: 'purchasing', type: 'goods_receipt', id: 'GR-1', lineId: 'L-2' },
    });
    const page = worklistPageSchema.parse(await readWorklist(readerOf(), {}));
    const started = page.rows.find((row) => row.requestId === requestId);
    const notStarted = page.rows.find((row) => row.requestId === plainId);
    expect(started?.inspection).toEqual({ unitsFinished: 1, unitsTotal: FEW_UNITS });
    expect(notStarted).toBeDefined();
    expect(notStarted).not.toHaveProperty('inspection');
    const countingReader = { db: counting.db };
    async function statementsOfPage(pageSize: number) {
      counting.reset();
      const read = await readWorklist(readerOf(countingReader), { pageSize });
      expect(read.rows).toHaveLength(pageSize);
      return counting.statements();
    }
    const forOne = await statementsOfPage(1);
    expect(await statementsOfPage(2)).toBe(forOne);
  });

  it('#950 TC7 a request of another tenant or branch, or with no inspection, is not found', async () => {
    const { requestId } = await startRun();
    const { requestId: notStartedId } = await createUnitRequest(clerk(), {
      sourceDocument: { module: 'purchasing', type: 'goods_receipt', id: 'GR-1', lineId: 'L-2' },
    });
    const otherTenant = database.fixture.tenants[1];
    if (!otherTenant) {
      throw new Error('the fixture needs a second tenant');
    }
    const stranger = otherTenant.users.corporate;
    const notFound = { code: 'WRITE-002' };
    await expect(readInspectionRun(readerOf(), notStartedId)).rejects.toMatchObject(notFound);
    await expect(readInspectionRun(readerOf(), uuidv7())).rejects.toMatchObject(notFound);
    await expect(
      readInspectionRun(readerOf({ branchId: branchOf(home(), 1).id }), requestId),
    ).rejects.toMatchObject(notFound);
    await expect(
      readInspectionRun(
        readerOf({
          auth: {
            tenantId: stranger.tenantId,
            userId: stranger.id,
            assignment: stranger.assignment,
          },
        }),
        requestId,
      ),
    ).rejects.toMatchObject(notFound);
  });
});
