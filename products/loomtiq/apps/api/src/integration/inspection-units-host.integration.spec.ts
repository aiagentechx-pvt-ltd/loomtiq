import 'reflect-metadata';
import {
  inspectionMoveErrors,
  inventoryCommandErrors,
  qualityDecisionErrors,
} from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
import { receiptLinesFor } from './host-support';
import { locationIdOf, useInspectionHost, type InspectionShift } from './inspection-host-support';

const database = useTestDatabase();
const THREAD_CODE = 'THR-POLY-01';
const PALLET = { code: 'PAL-1', typeKey: 'pallet' };
const CARTON_COUNT = 3;
const CARTON_PIECES = '10';
const LINE_PIECES = '30';
const THREAD_RECEIPT_INDEX = 1;
/** A short line the clerk marks for inspection; goods that never arrived stay in the counted quantity. */
const SHORT_MARKED_INSPECT = {
  kind: 'short',
  quantity: { value: '1', unit: 'H87' },
  reasonCode: 'count_difference',
  disposition: 'inspect',
  note: null,
  photoFileIds: [],
};

interface WorklistRow {
  requestId: string;
  number: string;
  version: number;
  state: string;
  item: { id: string; code: string };
  place?: { code: string } | null;
  unitCount?: number;
}

interface StockRow {
  item: { code: string };
  location: { code: string };
  status: string;
  statusReason: string | null;
  handlingUnit: { code: string } | null;
}

interface LedgerEntry {
  movementId: string;
  movementType: string;
}

describe('QUA-U8 inspection of a line of units through the host', () => {
  const { attempt, step, startShift, saveDraftReceipt, confirmReceipt } =
    useInspectionHost(database);

  type Shift = InspectionShift;

  /**
   * The thread has no stock yet, so it can be kept in handling units. The seeded announcement of
   * it has no cartons, so it is voided and announced again with three, which are received on one
   * pallet into the place and confirmed.
   */
  async function receiveCartons(shift: Shift, placeCode: string): Promise<void> {
    const seededId = shift.seeded.expectedReceiptIds[THREAD_RECEIPT_INDEX];
    if (!seededId) {
      throw new Error('QUA-U8 needs the seeded expected receipt of the thread');
    }
    const seeded = await step<{
      version: number;
      supplier: { id: string };
      lines: { purchaseOrderLineId: string; item: { id: string; code: string } }[];
    }>(shift, {
      method: 'GET',
      path: `/v1/purchasing/expected-receipts/${seededId}`,
      bearer: shift.owner,
    });
    const threadLine = seeded.lines.find((line) => line.item.code === THREAD_CODE);
    if (!threadLine) {
      throw new Error('QUA-U8 expected a thread line on the seeded expected receipt');
    }
    await step(shift, {
      method: 'POST',
      path: `/v1/purchasing/expected-receipts/${seededId}/void`,
      bearer: shift.owner,
      body: {
        commandId: uuidv7(),
        expectedReceiptId: seededId,
        expectedVersion: seeded.version,
        reason: 'Announced again with its cartons',
      },
    });
    await step(shift, {
      method: 'POST',
      path: '/v1/inventory/tracking-policy/dimensions',
      bearer: shift.owner,
      body: {
        commandId: uuidv7(),
        itemId: threadLine.item.id,
        lotTracked: false,
        expiryRequired: false,
        handlingUnitTracked: true,
      },
    });
    const announced = await step<{ expectedReceiptId: string }>(shift, {
      method: 'POST',
      path: '/v1/purchasing/expected-receipts',
      bearer: shift.owner,
      body: {
        commandId: uuidv7(),
        expectedReceiptId: null,
        expectedVersion: null,
        supplierId: seeded.supplier.id,
        expectedArrivalDate: shift.seeded.businessDate,
        supplierDocumentRef: null,
        vehicleRef: null,
        replaces: null,
        source: null,
        lines: [
          {
            purchaseOrderLineId: threadLine.purchaseOrderLineId,
            quantity: { value: LINE_PIECES, unit: 'H87' },
            supplierLotCode: null,
            units: Array.from({ length: CARTON_COUNT }, (_, index) => ({
              label: `CARTON-${index + 1}`,
              typeKey: 'carton',
              quantity: { value: CARTON_PIECES, unit: 'H87' },
              attributes: [],
            })),
          },
        ],
      },
    });
    const { expectedReceiptId } = announced;
    await step(shift, {
      method: 'POST',
      path: `/v1/purchasing/expected-receipts/${expectedReceiptId}/submit`,
      bearer: shift.owner,
      body: { commandId: uuidv7(), expectedReceiptId, expectedVersion: 1 },
    });
    const detail = await step<{
      supplier: { id: string };
      lines: {
        purchaseOrderLineId: string;
        item: { code: string };
        quantity: { value: string; unit: string };
        units: { unitId: string }[];
      }[];
    }>(shift, {
      method: 'GET',
      path: `/v1/purchasing/expected-receipts/${expectedReceiptId}`,
      bearer: shift.owner,
    });
    const draft = await saveDraftReceipt(shift, {
      bearer: shift.owner,
      supplierId: detail.supplier.id,
      expectedReceiptId,
      lines: receiptLinesFor(detail.lines, THREAD_CODE, () => locationIdOf(shift, placeCode)).map(
        (line) => ({ ...line, discrepancies: [SHORT_MARKED_INSPECT] }),
      ),
    });
    const goodsReceiptId = draft.goodsReceiptId;
    for (const unit of detail.lines.flatMap((line) => line.units)) {
      await step(shift, {
        method: 'POST',
        path: `/v1/purchasing/goods-receipts/${goodsReceiptId}/received-units`,
        bearer: shift.owner,
        body: {
          commandId: uuidv7(),
          businessDate: shift.seeded.businessDate,
          goodsReceiptId,
          packageId: unit.unitId,
          attributes: [],
          pallet: PALLET,
        },
      });
    }
    await step(shift, {
      method: 'POST',
      path: `/v1/purchasing/goods-receipts/${goodsReceiptId}/pallets/close`,
      bearer: shift.owner,
      body: {
        commandId: uuidv7(),
        businessDate: shift.seeded.businessDate,
        goodsReceiptId,
        palletCode: PALLET.code,
      },
    });
    // A shortage beyond tolerance needs a confirmer who did not enter it.
    await confirmReceipt(shift, shift.approver, draft);
  }

  async function cartonRequest(shift: Shift, state?: string): Promise<WorklistRow> {
    const worklist = await step<{ rows: WorklistRow[] }>(shift, {
      method: 'GET',
      path: `/v1/quality/worklist${state === undefined ? '' : `?state=${state}`}`,
      bearer: shift.storekeeper,
    });
    const row = worklist.rows.find(
      (candidate) => candidate.item.code === THREAD_CODE && candidate.unitCount !== undefined,
    );
    if (!row) {
      throw new Error('QUA-U8 expected an inspection request made of units');
    }
    return row;
  }

  async function cartonStock(shift: Shift): Promise<StockRow[]> {
    const stock = await step<{ rows: StockRow[] }>(shift, {
      method: 'GET',
      path: '/v1/inventory/stock',
      bearer: shift.storekeeper,
    });
    return stock.rows.filter((row) => row.item.code === THREAD_CODE && row.handlingUnit !== null);
  }

  function decide(
    shift: Shift,
    held: WorklistRow,
    choice: { action: 'release' | 'reject'; reason: string | null },
  ) {
    return {
      method: 'POST' as const,
      path: `/v1/quality/requests/${held.requestId}/disposition`,
      bearer: shift.inspector,
      body: {
        commandId: uuidv7(),
        requestId: held.requestId,
        expectedRequestVersion: held.version,
        ...choice,
      },
    };
  }

  it('QUA-U8 TC1 shows one ready request of three units at the quality place, with every unit held awaiting inspection', async () => {
    const shift = await startShift();
    await receiveCartons(shift, 'QUA-01');

    const held = await cartonRequest(shift);

    expect(held).toMatchObject({
      state: 'ready',
      unitCount: CARTON_COUNT,
      place: { code: 'QUA-01' },
    });
    const keys = await cartonStock(shift);
    expect(keys).toHaveLength(CARTON_COUNT);
    expect(keys).toEqual(
      Array.from({ length: CARTON_COUNT }, () =>
        expect.objectContaining({
          location: expect.objectContaining({ code: 'QUA-01' }),
          status: 'quality_hold',
          statusReason: 'awaiting_qc',
        }),
      ),
    );
  });

  it('QUA-U8 TC2 releases every unit with one status change and decides the request', async () => {
    const shift = await startShift();
    await receiveCartons(shift, 'QUA-01');
    const held = await cartonRequest(shift);

    const decision = await step<{ movementId: string }>(
      shift,
      decide(shift, held, { action: 'release', reason: null }),
    );

    const keys = await cartonStock(shift);
    expect(keys).toHaveLength(CARTON_COUNT);
    expect(keys.map((key) => key.status)).toEqual(Array(CARTON_COUNT).fill('available'));
    const ledger = await step<{ rows: LedgerEntry[] }>(shift, {
      method: 'GET',
      path: `/v1/inventory/ledger?itemId=${held.item.id}&movementType=status_change`,
      bearer: shift.storekeeper,
    });
    expect([...new Set(ledger.rows.map((entry) => entry.movementId))]).toEqual([
      decision.movementId,
    ]);
    expect(await cartonRequest(shift, 'decided')).toMatchObject({
      requestId: held.requestId,
      state: 'decided',
    });
  });

  it('QUA-U8 TC3 blocks every unit as rejected when the request is rejected', async () => {
    const shift = await startShift();
    await receiveCartons(shift, 'QUA-01');
    const held = await cartonRequest(shift);

    await step(shift, decide(shift, held, { action: 'reject', reason: 'Shade differs' }));

    const keys = await cartonStock(shift);
    expect(keys).toHaveLength(CARTON_COUNT);
    expect(keys).toEqual(
      Array.from({ length: CARTON_COUNT }, () =>
        expect.objectContaining({ status: 'blocked', statusReason: 'rejected' }),
      ),
    );
  });

  it('QUA-U8 TC4 leaves units received into a receiving place requested, refusing the move and the decision', async () => {
    const shift = await startShift();
    await receiveCartons(shift, 'RCV-01');
    const waiting = await cartonRequest(shift);
    expect(waiting).toMatchObject({ state: 'requested', unitCount: CARTON_COUNT });

    const move = await attempt(shift, {
      method: 'POST',
      path: `/v1/quality/requests/${waiting.requestId}/move-to-inspection`,
      bearer: shift.storekeeper,
      body: {
        commandId: uuidv7(),
        businessDate: shift.seeded.businessDate,
        requestId: waiting.requestId,
        expectedRequestVersion: waiting.version,
        toLocationId: locationIdOf(shift, 'INS-01'),
      },
    });
    const decision = await attempt(
      shift,
      decide(shift, waiting, { action: 'release', reason: null }),
    );

    expect(move.status).toBe(400);
    expect(move.body.fields).toEqual([
      { field: 'requestId', message: inspectionMoveErrors.unitsNotMovable.message },
    ]);
    expect(decision.status).toBe(400);
    expect(decision.body.fields).toEqual([
      { field: 'requestId', message: qualityDecisionErrors.requestNotReady.message },
    ]);
  });

  it('QUA-U8 TC5 refuses to reverse the movement that released the units', async () => {
    const shift = await startShift();
    await receiveCartons(shift, 'QUA-01');
    const held = await cartonRequest(shift);
    const decision = await step<{ movementId: string }>(
      shift,
      decide(shift, held, { action: 'release', reason: null }),
    );

    const reversal = await attempt(shift, {
      method: 'POST',
      path: '/v1/inventory/movements/reversal',
      bearer: shift.owner,
      body: {
        commandId: uuidv7(),
        businessDate: shift.seeded.businessDate,
        movementId: decision.movementId,
        reasonCode: 'correction',
      },
    });

    expect(reversal.status).toBe(422);
    expect(reversal.body.code).toBe(inventoryCommandErrors.reversalNotAllowed.code);
  });
});
