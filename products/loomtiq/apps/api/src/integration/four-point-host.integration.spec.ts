import 'reflect-metadata';
import { uuidv7 } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
import { demoReceivedRollOrder } from '../demo/seed-roll-data';
import { THREAD_CODE, receiveMarkedCartons } from './carton-announcement-support';
import { useInspectionHost, type InspectionShift } from './inspection-host-support';
import { FOURTEEN_POINTS, rollInspectionSteps } from './roll-inspection-support';

const database = useTestDatabase();
const ROLL_COUNT = 3;
const ROLL_PIECES = '10';
const LINE_PIECES = '30';
/**
 * Sixteen 4-point holes make 64 points: 40.6 per 100 square yards, over the roll limit of 40. With
 * two rolls of 14 points the lot average is 19.5, still within its limit of 20.
 */
const OVER_THE_LIMIT = Array.from({ length: 16 }, () => 'hole' as const);
const [{ itemCode: SEEDED_FABRIC }] = demoReceivedRollOrder.lines;
/** The seeded delivery of rolls that is still expected. */
const ROLL_RECEIPT_INDEX = 3;

interface StockRow {
  item: { code: string };
  status: string;
  handlingUnit: { code: string } | null;
}

interface LedgerEntry {
  movementId: string;
}

describe('#963 four-point inspection through the host', () => {
  const host = useInspectionHost(database);
  const { step, startShift } = host;
  const { rollRequest, inspectorWrite, inspectLot } = rollInspectionSteps(host);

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
      await rollRequest(shift, THREAD_CODE),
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
    const held = await rollRequest(shift, THREAD_CODE);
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

  it('#1444 TC4 the menu read names the 4-point method, which the loaded standards use', async () => {
    const shift = await startShift();
    const menu = await host.attempt(shift, {
      method: 'GET',
      path: '/auth/menu',
      bearer: shift.storekeeper,
    });
    expect(menu.status).toBe(200);
    expect(menu.body).toMatchObject({ scoringMethodsInUse: ['four_point'] });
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
