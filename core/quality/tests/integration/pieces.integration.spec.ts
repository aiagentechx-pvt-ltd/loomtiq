import { sampleErrors, type InspectionStandard, type SamplingPlan } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { auditedFields, refusalBody } from './capture-fixtures';
import {
  captureUnit,
  finishInspection,
  finishInspectionBody,
  finishUnit,
  finishUnitBody,
} from './finish-fixtures';
import { create, requestBody } from './request-fixtures';
import { standardA } from './start-inspection-fixtures';
import {
  clerk,
  portsWithPlan,
  readRun,
  resetForSampling,
  sampleRowsOf,
  snapshotOf,
  startBody,
  startWith,
  storedInspection,
  tenPercentPlan,
  unitsOf,
} from './start-sample-fixtures';

const fiftyPieces: SamplingPlan = {
  method: 'fixed',
  basis: 'pieces',
  selection: 'manual',
  fixedCount: 50,
  flaggedUnitsJoin: false,
  onUnitFail: { action: 'none' },
};

const piecesTable: InspectionStandard = {
  ...standardA,
  samplingTable: {
    code: 'table_a',
    label: 'Table A',
    classCodes: ['minor'],
    bands: [
      {
        lotSizeFrom: 281,
        lotSizeTo: 500,
        sampleSize: 80,
        accept: { minor: 1 },
        reject: { minor: 2 },
      },
    ],
  },
};

describe('an inspection that counts pieces', () => {
  beforeEach(resetForSampling);

  /** Makes a ready request of one lot, without handling units. */
  async function createLot(value: string, unit = 'H87'): Promise<string> {
    const { data: created } = await create(
      clerk(),
      requestBody({
        stockKeyId: uuidv7(),
        lot: { lotCode: 'LOT-A', quantity: { value, unit }, units: [] },
      }),
    );
    return created.requestId;
  }

  /** Makes a ready request of cartons that hold 30 pieces each, and starts it. */
  async function startCartons(cartonCount: number, plan: SamplingPlan | null = fiftyPieces) {
    const stockKeys = Array.from({ length: cartonCount }, (_carton, index) => ({
      stockKeyId: uuidv7(),
      handlingUnitCode: `CARTON-${index + 1}`,
      quantity: { value: '30', unit: 'H87' },
    }));
    const quantity = { value: String(cartonCount * 30), unit: 'H87' };
    const { data: created } = await create(
      clerk(),
      requestBody({
        stockKeyId: null,
        stockKeys,
        lot: { lotCode: 'LOT-A', quantity, units: [] },
      }),
    );
    await startWith(portsWithPlan(plan), startBody(created.requestId));
    const unitIds = (await unitsOf(created.requestId)).map((unit) => unit.id);
    return { requestId: created.requestId, unitIds };
  }

  async function finishWithPieces(unitId: string, piecesChecked?: number) {
    await captureUnit(unitId);
    return finishUnit(finishUnitBody(unitId, { piecesChecked }));
  }

  it('#2056 TC1 starts with a target in pieces and picks no unit', async () => {
    const requestId = await createLot('500');
    await startWith(portsWithPlan(fiftyPieces), startBody(requestId));
    expect(await snapshotOf(requestId)).toMatchObject({
      skipped: false,
      lots: [{ lotSize: 500, targetSize: 50 }],
    });
    expect(await sampleRowsOf(requestId)).toEqual([]);
  });

  it('#2056 TC1 reads the table for the pieces of the lot', async () => {
    const requestId = await createLot('500');
    const { fixedCount: _fixedCount, ...plan } = fiftyPieces;
    const tablePlan: SamplingPlan = { ...plan, method: 'acceptance_table', tableCode: 'table_a' };
    const listed = {
      standard: { ...piecesTable, sampling: tablePlan },
      parameters: { classes: { minor: {} } },
    };
    await startWith(portsWithPlan(tablePlan, { standards: () => [listed] }), startBody(requestId));
    expect(await snapshotOf(requestId)).toMatchObject({
      lots: [{ lotSize: 500, targetSize: 80 }],
      tableRow: { sampleSize: 80 },
    });
  });

  it.each([
    ['500', 'KGM'],
    ['500.5', 'H87'],
  ])('#2056 TC2 is not started for a lot of %s %s', async (value, unit) => {
    const requestId = await createLot(value, unit);
    const { code, message } = sampleErrors.piecesBasisNeedsCountUnit;
    expect(
      await refusalBody(startWith(portsWithPlan(fiftyPieces), startBody(requestId))),
    ).toMatchObject({
      code,
      fields: [{ field: 'requestId', message: `${message} ${value} ${unit}` }],
    });
    expect(await storedInspection(requestId)).toBeUndefined();
  });

  it('#2056 TC3 asks how many pieces of a unit were checked, and keeps the number', async () => {
    const {
      unitIds: [unitId = ''],
    } = await startCartons(2);
    expect(await refusalBody(finishWithPieces(unitId))).toMatchObject({
      code: sampleErrors.piecesCheckedRequired.code,
    });
    await finishUnit(finishUnitBody(unitId, { piecesChecked: 20 }));
    expect(await auditedFields('inspection_unit', unitId)).toMatchObject({ pieces_checked: '20' });
  });

  it.each([
    ['a plan on units', tenPercentPlan],
    ['no plan', null],
  ])('#2056 TC4 takes no number of pieces with %s', async (_name, plan) => {
    const {
      unitIds: [unitId = ''],
    } = await startCartons(2, plan);
    expect(await refusalBody(finishWithPieces(unitId, 20))).toMatchObject({
      code: sampleErrors.piecesCheckedNotAllowed.code,
    });
  });

  it('#2056 TC5 takes no more pieces than the unit holds', async () => {
    const {
      unitIds: [unitId = ''],
    } = await startCartons(2);
    expect(await refusalBody(finishWithPieces(unitId, 31))).toMatchObject({
      code: sampleErrors.piecesCheckedTooMany.code,
    });
  });

  it('#2056 TC6 finishes once the pieces checked reach the target', async () => {
    const { requestId, unitIds } = await startCartons(3);
    const [first = '', second = '', third = ''] = unitIds;
    await finishWithPieces(first, 20);
    await finishWithPieces(second, 20);
    const { code, message } = sampleErrors.samplePiecesShort;
    const finishLot = () => finishInspection(finishInspectionBody(requestId));
    expect(await refusalBody(finishLot())).toMatchObject({
      code,
      fields: [{ field: 'requestId', message: `${message} 40 of 50` }],
    });
    await finishWithPieces(third, 20);
    expect((await finishLot()).data.state).toBe('awaiting_decision');
  });

  it('#2056 TC6 finishes a lot that has no handling units', async () => {
    const requestId = await createLot('500');
    await startWith(portsWithPlan(fiftyPieces), startBody(requestId));
    const [unit] = await unitsOf(requestId);
    await finishWithPieces(unit?.id ?? '', 50);
    const { data: finished } = await finishInspection(finishInspectionBody(requestId));
    expect(finished.state).toBe('awaiting_decision');
  });

  it('#2056 TC7 stores the pieces once for a retry, and the run gives them back', async () => {
    const {
      requestId,
      unitIds: [unitId = ''],
    } = await startCartons(2);
    await captureUnit(unitId);
    const body = finishUnitBody(unitId, { piecesChecked: 20 });
    const { data: stored } = await finishUnit(body);
    expect((await finishUnit(body)).data).toEqual(stored);
    const run = await readRun(requestId);
    expect(run.units.map((unit) => unit.piecesChecked)).toEqual([20, null]);
  });
});
