import 'reflect-metadata';
import { uuidv7 } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
import { demoReceivedRollOrder } from '../demo/seed-data';
import { THREAD_CODE, receiveMarkedCartons } from './carton-announcement-support';
import { useInspectionHost, type InspectionShift } from './inspection-host-support';

const database = useTestDatabase();
const ROLL_COUNT = 3;
const ROLL_PIECES = '10';
const LINE_PIECES = '30';
const ROLL_LENGTH = { value: '91.0', unit: 'MTR' };
const ROLL_WIDTH = { value: '57', unit: 'INH' };
/** Three 4-point holes and one 2-point slub make 14 points on a roll. */
const FOURTEEN_POINTS = ['hole', 'hole', 'hole', 'slub'] as const;
/**
 * Sixteen 4-point holes make 64 points: 40.6 per 100 square yards, over the roll limit of 40. With
 * two rolls of 14 points the lot average is 19.5, still within its limit of 20.
 */
const OVER_THE_LIMIT = Array.from({ length: 16 }, () => 'hole' as const);
const [{ itemCode: SEEDED_FABRIC }] = demoReceivedRollOrder.lines;
/** The seeded delivery of rolls that is still expected. */
const ROLL_RECEIPT_INDEX = 3;

interface WorklistRow {
  requestId: string;
  version: number;
  state: string;
  item: { id: string; code: string };
  place?: { code: string } | null;
  unitCount?: number;
}

interface StockRow {
  item: { code: string };
  status: string;
  handlingUnit: { code: string } | null;
}

interface LedgerEntry {
  movementId: string;
}

interface Measure {
  code: string;
  value: string;
}

interface InspectionRun {
  requestVersion: number;
  units: {
    inspectionUnitId: string;
    stockKeyId: string | null;
    label: string;
    state: string;
    score: { verdict: string; measures: Measure[] } | null;
  }[];
  lotResult: { verdict: string; unitsInspected: number; measures: Measure[] } | null;
}

describe('#963 four-point inspection through the host', () => {
  const host = useInspectionHost(database);
  const { step, startShift } = host;

  type Shift = InspectionShift;

  /** Three rolls arrive on one pallet into the quality place and are confirmed. */
  async function receiveRolls(shift: Shift): Promise<void> {
    await receiveMarkedCartons(host, shift, {
      cartonCount: ROLL_COUNT,
      cartonPieces: ROLL_PIECES,
      linePieces: LINE_PIECES,
      keptInUnits: true,
      placeCode: 'QUA-01',
    });
  }

  async function rollRequest(shift: Shift, itemCode: string = THREAD_CODE): Promise<WorklistRow> {
    const worklist = await step<{ rows: WorklistRow[] }>(shift, {
      method: 'GET',
      path: '/v1/quality/worklist',
      bearer: shift.storekeeper,
    });
    const row = worklist.rows.find(
      (candidate) => candidate.item.code === itemCode && candidate.unitCount !== undefined,
    );
    if (!row) {
      throw new Error(`Expected an inspection request for ${itemCode} made of rolls`);
    }
    return row;
  }

  function inspectorWrite(shift: Shift, path: string, body: object) {
    return step(shift, {
      method: 'POST',
      path,
      bearer: shift.inspector,
      body: { commandId: uuidv7(), ...body },
    });
  }

  function inspectorRead<T>(shift: Shift, path: string) {
    return step<T>(shift, { method: 'GET', path, bearer: shift.inspector });
  }

  function readRun(shift: Shift, requestId: string): Promise<InspectionRun> {
    return inspectorRead(shift, `/v1/quality/requests/${requestId}/inspection`);
  }

  /** The inspector starts the default standard on the request. */
  async function startInspection(shift: Shift, held: WorklistRow): Promise<void> {
    const setup = await inspectorRead<{ standards: { code: string; isDefault: boolean }[] }>(
      shift,
      '/v1/quality/inspection-setup',
    );
    const standard = setup.standards.find((candidate) => candidate.isDefault);
    if (!standard) {
      throw new Error('#963 expected a default standard from the pack');
    }
    await inspectorWrite(shift, `/v1/quality/requests/${held.requestId}/inspection/start`, {
      businessDate: shift.seeded.businessDate,
      requestId: held.requestId,
      expectedRequestVersion: held.version,
      standardCode: standard.code,
    });
  }

  /** Measures one roll, records its defects and finishes it. */
  async function inspectRoll(shift: Shift, inspectionUnitId: string, defects: readonly string[]) {
    const unitPath = `/v1/quality/inspection-units/${inspectionUnitId}`;
    const common = { businessDate: shift.seeded.businessDate, inspectionUnitId };
    await inspectorWrite(shift, `${unitPath}/results`, {
      ...common,
      characteristicCode: 'actual_length',
      value: ROLL_LENGTH,
    });
    await inspectorWrite(shift, `${unitPath}/results`, {
      ...common,
      characteristicCode: 'cuttable_width',
      value: ROLL_WIDTH,
    });
    for (const defectCode of defects) {
      await inspectorWrite(shift, `${unitPath}/defects`, {
        ...common,
        defectCode,
        severityClass: defectCode === 'slub' ? 'points_2' : 'points_4',
        along: null,
        zone: null,
      });
    }
    await inspectorWrite(shift, `${unitPath}/finish`, common);
  }

  /** Starts the inspection, finishes each roll with its defects and finishes the lot. */
  async function inspectLot(
    shift: Shift,
    held: WorklistRow,
    defectsOfRoll: readonly (readonly string[])[],
  ): Promise<InspectionRun> {
    await startInspection(shift, held);
    const started = await readRun(shift, held.requestId);
    for (const [index, unit] of started.units.entries()) {
      await inspectRoll(shift, unit.inspectionUnitId, defectsOfRoll[index] ?? []);
    }
    const measured = await readRun(shift, held.requestId);
    await inspectorWrite(shift, `/v1/quality/requests/${held.requestId}/inspection/finish`, {
      businessDate: shift.seeded.businessDate,
      requestId: held.requestId,
      expectedRequestVersion: measured.requestVersion,
    });
    return readRun(shift, held.requestId);
  }

  async function rollStock(shift: Shift, itemCode: string = THREAD_CODE): Promise<StockRow[]> {
    const stock = await step<{ rows: StockRow[] }>(shift, {
      method: 'GET',
      path: '/v1/inventory/stock',
      bearer: shift.storekeeper,
    });
    return stock.rows.filter((row) => row.item.code === itemCode && row.handlingUnit !== null);
  }

  async function statusChangeMovements(shift: Shift, itemId: string): Promise<string[]> {
    const ledger = await step<{ rows: LedgerEntry[] }>(shift, {
      method: 'GET',
      path: `/v1/inventory/ledger?itemId=${itemId}&movementType=status_change`,
      bearer: shift.storekeeper,
    });
    return [...new Set(ledger.rows.map((entry) => entry.movementId))];
  }

  it('#963 TC2 shows 8.9 points per 100 square yards for each of three rolls with 14 points, and the lot result', async () => {
    const shift = await startShift();
    await receiveRolls(shift);

    const run = await inspectLot(
      shift,
      await rollRequest(shift),
      Array.from({ length: ROLL_COUNT }, () => FOURTEEN_POINTS),
    );

    expect(run.units).toHaveLength(ROLL_COUNT);
    for (const unit of run.units) {
      expect(unit.state).toBe('finished');
      expect(unit.score?.measures).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ code: 'points_total', value: '14.000000' }),
          expect.objectContaining({ code: 'points_per_area', value: '8.900000' }),
        ]),
      );
    }
    expect(run.lotResult).toMatchObject({ verdict: 'pass', unitsInspected: ROLL_COUNT });
    expect(run.lotResult?.measures).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'average_points_per_area', value: '8.900000' }),
      ]),
    );
  });

  it('#963 TC3 releases two rolls and rejects the one over the limit with one movement, and a repeat changes nothing', async () => {
    const shift = await startShift();
    await receiveRolls(shift);
    const held = await rollRequest(shift);
    const run = await inspectLot(shift, held, [FOURTEEN_POINTS, FOURTEEN_POINTS, OVER_THE_LIMIT]);
    const failedRoll = run.units.find((unit) => unit.score?.verdict === 'fail');
    if (!failedRoll?.stockKeyId) {
      throw new Error('#963 expected the third roll to fail with a stock key');
    }
    const decision = {
      commandId: uuidv7(),
      requestId: held.requestId,
      expectedRequestVersion: run.requestVersion,
      action: 'release',
      reason: 'Over the 4-point limit',
      unitActions: [{ stockKeyId: failedRoll.stockKeyId, action: 'reject' }],
    };
    const decide = () =>
      step<{ movementId: string }>(shift, {
        method: 'POST',
        path: `/v1/quality/requests/${held.requestId}/disposition`,
        bearer: shift.inspector,
        body: decision,
      });

    const first = await decide();
    const stockAfterFirst = await rollStock(shift);
    const repeat = await decide();

    expect(stockAfterFirst.map((row) => row.status).sort()).toEqual([
      'available',
      'available',
      'blocked',
    ]);
    expect(await statusChangeMovements(shift, held.item.id)).toEqual([first.movementId]);
    expect(repeat).toEqual(first);
    expect(await rollStock(shift)).toEqual(stockAfterFirst);
  });

  it('#1035 TC2 a fresh seed has one ready request for three fabric rolls at the inspection area', async () => {
    const shift = await startShift();

    expect(await rollRequest(shift, SEEDED_FABRIC)).toMatchObject({
      state: 'ready',
      unitCount: ROLL_COUNT,
      place: { code: 'INS-01' },
    });
  });

  it('#1035 TC3 the seeded rolls can be inspected, two released and the one over the limit rejected', async () => {
    const shift = await startShift();
    const held = await rollRequest(shift, SEEDED_FABRIC);
    const run = await inspectLot(shift, held, [FOURTEEN_POINTS, FOURTEEN_POINTS, OVER_THE_LIMIT]);
    const failedRoll = run.units.find((unit) => unit.score?.verdict === 'fail');
    if (!failedRoll?.stockKeyId) {
      throw new Error('#1035 expected the third roll to fail with a stock key');
    }

    await inspectorWrite(shift, `/v1/quality/requests/${held.requestId}/disposition`, {
      requestId: held.requestId,
      expectedRequestVersion: run.requestVersion,
      action: 'release',
      reason: 'Over the 4-point limit',
      unitActions: [{ stockKeyId: failedRoll.stockKeyId, action: 'reject' }],
    });

    const rolls = await rollStock(shift, SEEDED_FABRIC);
    expect(rolls.map((roll) => roll.status).sort()).toEqual(['available', 'available', 'blocked']);
  });

  it('#1035 TC4 a fresh seed has an open expected receipt that declares three fabric rolls with their lengths', async () => {
    const shift = await startShift();

    const receipt = await step<{
      status: string;
      lines: { item: { code: string }; units: { typeKey: string; attributes: unknown[] }[] }[];
    }>(shift, {
      method: 'GET',
      path: `/v1/purchasing/expected-receipts/${shift.seeded.expectedReceiptIds[ROLL_RECEIPT_INDEX]}`,
      bearer: shift.clerk,
    });

    expect(receipt.status).toBe('submitted');
    expect(receipt.lines).toHaveLength(1);
    expect(receipt.lines[0]?.item.code).toBe(SEEDED_FABRIC);
    expect(receipt.lines[0]?.units).toEqual(
      Array.from({ length: ROLL_COUNT }, () =>
        expect.objectContaining({
          typeKey: 'roll',
          attributes: [expect.objectContaining({ code: 'actual_length', source: 'supplier' })],
        }),
      ),
    );
  });
});
