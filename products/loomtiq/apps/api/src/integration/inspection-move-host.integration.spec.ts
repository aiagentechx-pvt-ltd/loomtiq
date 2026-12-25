import 'reflect-metadata';
import { uuidv7 } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
import { receiptLinesFor } from './host-support';
import { locationIdOf, useInspectionHost, type InspectionShift } from './inspection-host-support';

const database = useTestDatabase();
const FABRIC_CODE = 'FAB-WOV-01';

interface WorklistRow {
  requestId: string;
  number: string;
  version: number;
  state: string;
  item: { code: string };
  place?: { code: string } | null;
}

interface StockRow {
  item: { code: string };
  location: { code: string };
  status: string;
  onHand: { value: string };
}

interface LedgerEntry {
  movementType: string;
  from: { code: string };
  to: { code: string };
  sourceDocument: { type: string; code: string } | null;
}

describe('INS-T09 inspection move through the host', () => {
  const { step, startShift, saveDraftReceipt, confirmReceipt } = useInspectionHost(database);

  type Shift = InspectionShift;

  /** The clerk confirms the first expected receipt: the fabric to QUA-01, the rest to RCV-01. */
  async function receiveFabricIntoQuarantine(shift: Shift): Promise<void> {
    const expectedReceiptId = shift.seeded.expectedReceiptIds[0];
    if (!expectedReceiptId) {
      throw new Error('INS-T09 needs a seeded expected receipt');
    }
    const detail = await step<{
      supplier: { id: string };
      lines: {
        purchaseOrderLineId: string;
        item: { code: string };
        quantity: { value: string; unit: string };
        supplierLotCode: string | null;
      }[];
    }>(shift, {
      method: 'GET',
      path: `/v1/purchasing/expected-receipts/${expectedReceiptId}`,
      bearer: shift.clerk,
    });
    const draft = await saveDraftReceipt(shift, {
      bearer: shift.clerk,
      supplierId: detail.supplier.id,
      expectedReceiptId,
      lines: receiptLinesFor(detail.lines, FABRIC_CODE, (code) => locationIdOf(shift, code)),
    });
    await confirmReceipt(shift, shift.clerk, draft);
  }

  async function fabricRequest(shift: Shift): Promise<WorklistRow> {
    const worklist = await step<{ rows: WorklistRow[] }>(shift, {
      method: 'GET',
      path: '/v1/quality/worklist',
      bearer: shift.storekeeper,
    });
    const row = worklist.rows.find((candidate) => candidate.item.code === FABRIC_CODE);
    if (!row) {
      throw new Error('INS-T09 expected an inspection request for the fabric');
    }
    return row;
  }

  it('INS-T09 TC2 the storekeeper moves a held lot to the inspection area, the ledger names the request, and the released lot waits there for put-away', async () => {
    const shift = await startShift();
    await receiveFabricIntoQuarantine(shift);
    const held = await fabricRequest(shift);
    expect(held.place).toMatchObject({ code: 'QUA-01' });

    const moved = await step<{ version: number; state: string; movementId: string }>(shift, {
      method: 'POST',
      path: `/v1/quality/requests/${held.requestId}/move-to-inspection`,
      bearer: shift.storekeeper,
      body: {
        commandId: uuidv7(),
        businessDate: shift.seeded.businessDate,
        requestId: held.requestId,
        expectedRequestVersion: held.version,
        toLocationId: locationIdOf(shift, 'INS-01'),
      },
    });

    const ledger = await step<{ rows: LedgerEntry[] }>(shift, {
      method: 'GET',
      path: '/v1/inventory/ledger?itemId=' + (await fabricItemId(shift)),
      bearer: shift.storekeeper,
    });
    const transfer = ledger.rows.find((entry) => entry.movementType === 'transfer');
    expect(transfer).toMatchObject({
      from: { code: 'QUA-01' },
      to: { code: 'INS-01' },
      sourceDocument: { type: 'inspection_request', code: held.number },
    });
    expect((await fabricRequest(shift)).place).toMatchObject({ code: 'INS-01' });

    await step(shift, {
      method: 'POST',
      path: `/v1/quality/requests/${held.requestId}/disposition`,
      bearer: shift.inspector,
      body: {
        commandId: uuidv7(),
        requestId: held.requestId,
        expectedRequestVersion: moved.version,
        action: 'release',
        reason: null,
      },
    });

    const putAway = await step<{ rows: StockRow[] }>(shift, {
      method: 'GET',
      path: '/v1/inventory/stock?locationType=quality&status=available',
      bearer: shift.storekeeper,
    });
    expect(
      putAway.rows.filter((row) => row.item.code === FABRIC_CODE && row.location.code === 'INS-01'),
    ).toMatchObject([{ status: 'available', onHand: { value: '100' } }]);
  });

  async function fabricItemId(shift: Shift): Promise<string> {
    const stock = await step<{ rows: { item: { id: string; code: string } }[] }>(shift, {
      method: 'GET',
      path: '/v1/inventory/stock',
      bearer: shift.storekeeper,
    });
    const row = stock.rows.find((candidate) => candidate.item.code === FABRIC_CODE);
    if (!row) {
      throw new Error('INS-T09 expected fabric stock');
    }
    return row.item.id;
  }
});
