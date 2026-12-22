import 'reflect-metadata';
import { inventoryCommandErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
import { THREAD_CODE, receiveMarkedCartons } from './carton-announcement-support';
import { useInspectionHost, type InspectionShift } from './inspection-host-support';

const database = useTestDatabase();
const CARTON_COUNT = 3;
const CARTON_PIECES = '10';
const LINE_PIECES = '30';
const PIECE_UNIT = 'H87';

interface WorklistRow {
  requestId: string;
  version: number;
  item: { id: string; code: string };
  unitCount?: number;
}

interface StockRow {
  stockKeyId: string;
  item: { code: string };
  status: string;
  statusReason: string | null;
  handlingUnit: { code: string } | null;
}

describe('#990 a direct status change out of quality hold, through the host', () => {
  const host = useInspectionHost(database);
  const { attempt, step, startShift } = host;

  type Shift = InspectionShift;

  async function receiveHeldCartons(shift: Shift): Promise<void> {
    await receiveMarkedCartons(host, shift, {
      cartonCount: CARTON_COUNT,
      cartonPieces: CARTON_PIECES,
      linePieces: LINE_PIECES,
      keptInUnits: true,
      placeCode: 'QUA-01',
    });
  }

  async function readRows<Row>(shift: Shift, path: string): Promise<Row[]> {
    const page = await step<{ rows: Row[] }>(shift, {
      method: 'GET',
      path,
      bearer: shift.storekeeper,
    });
    return page.rows;
  }

  async function cartonStock(shift: Shift): Promise<StockRow[]> {
    const rows = await readRows<StockRow>(shift, '/v1/inventory/stock');
    return rows.filter((row) => row.item.code === THREAD_CODE && row.handlingUnit !== null);
  }

  async function cartonRequest(shift: Shift): Promise<WorklistRow> {
    const rows = await readRows<WorklistRow>(shift, '/v1/quality/worklist');
    const held = rows.find((row) => row.item.code === THREAD_CODE && row.unitCount !== undefined);
    if (!held) {
      throw new Error('#990 expected an inspection request made of units');
    }
    return held;
  }

  /** The inspector, who holds the status-change right, releases one held carton by hand. */
  function releaseByHand(shift: Shift, stockKeyId: string, dispositionId: string) {
    return attempt(shift, {
      method: 'POST',
      path: '/v1/inventory/movements/status-change',
      bearer: shift.inspector,
      body: {
        commandId: uuidv7(),
        businessDate: shift.seeded.businessDate,
        reasonCode: 'quality_release',
        dispositionId,
        lines: [
          {
            stockKeyId,
            quantity: { value: CARTON_PIECES, unit: PIECE_UNIT },
            toStatus: 'available',
            toStatusReason: null,
          },
        ],
      },
    });
  }

  it('#990 refuses a hand release with an invented disposition id and leaves the stock held', async () => {
    const shift = await startShift();
    await receiveHeldCartons(shift);
    const [held] = await cartonStock(shift);
    if (!held) {
      throw new Error('#990 expected held cartons');
    }

    const answer = await releaseByHand(shift, held.stockKeyId, uuidv7());

    // `disposition_required` has always answered 400 (an invalid field); it is not a 422 refusal.
    expect(answer.status).toBe(400);
    expect(answer.body.fields).toEqual([
      expect.objectContaining({
        field: 'lines.0.stockKeyId',
        message: `${inventoryCommandErrors.dispositionRequired.message} (${held.stockKeyId})`,
      }),
    ]);
    expect(await cartonStock(shift)).toEqual(
      Array.from({ length: CARTON_COUNT }, () =>
        expect.objectContaining({ status: 'quality_hold', statusReason: 'awaiting_qc' }),
      ),
    );
  });

  it("#990 still releases every unit through quality's own decision", async () => {
    const shift = await startShift();
    await receiveHeldCartons(shift);
    const request = await cartonRequest(shift);

    await step(shift, {
      method: 'POST',
      path: `/v1/quality/requests/${request.requestId}/disposition`,
      bearer: shift.inspector,
      body: {
        commandId: uuidv7(),
        requestId: request.requestId,
        expectedRequestVersion: request.version,
        action: 'release',
        reason: null,
      },
    });

    expect(await cartonStock(shift)).toEqual(
      Array.from({ length: CARTON_COUNT }, () => expect.objectContaining({ status: 'available' })),
    );
  });
});
