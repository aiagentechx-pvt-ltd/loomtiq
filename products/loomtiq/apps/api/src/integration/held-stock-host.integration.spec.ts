import 'reflect-metadata';
import { inventoryMovementPaths, qualityDecisionErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
import {
  confirmedFabricReceipt,
  fabricRequestRead,
  locationIdOf,
  useInspectionHost,
  type InspectionShift,
} from './inspection-host-support';

const database = useTestDatabase();
const FABRIC_CODE = 'FAB-WOV-01';

interface StockRow {
  stockKeyId: string;
  item: { code: string };
  location: { code: string };
  status: string;
  onHand: { value: string; unit: string };
}

describe('#900 stock added to a held key, through the host', () => {
  const host = useInspectionHost(database);
  const { attempt, step, startShift } = host;

  /** The fabric at the quarantine bay in one status; a key that is empty is not listed. */
  async function fabricIn(shift: InspectionShift, status: string): Promise<StockRow | undefined> {
    const stock = await step<{ rows: StockRow[] }>(shift, {
      method: 'GET',
      path: '/v1/inventory/stock',
      bearer: shift.storekeeper,
    });
    return stock.rows.find(
      (row) =>
        row.item.code === FABRIC_CODE && row.location.code === 'QUA-01' && row.status === status,
    );
  }

  async function adjustHeldFabric(shift: InspectionShift, value: string): Promise<void> {
    const held = await fabricIn(shift, 'quality_hold');
    if (!held) {
      throw new Error(`No ${FABRIC_CODE} on hold at QUA-01 to adjust.`);
    }
    await step(shift, {
      method: 'POST',
      path: inventoryMovementPaths.adjustment,
      bearer: shift.owner,
      body: {
        commandId: uuidv7(),
        businessDate: shift.seeded.businessDate,
        reasonCode: 'correction',
        lines: [{ stockKeyId: held.stockKeyId, quantity: { value, unit: 'MTR' } }],
      },
    });
  }

  function release(shift: InspectionShift, request: { requestId: string; version: number }) {
    return attempt(shift, {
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
  }

  it('#900 TC1 refuses the release while an adjustment left 5 m nobody asked about, and allows it once adjusted back', async () => {
    const shift = await startShift();
    await confirmedFabricReceipt(host, shift, 'No expected fabric receipt.');
    const request = await fabricRequestRead(host, shift, 'No fabric request.');
    await adjustHeldFabric(shift, '5');

    const refused = await release(shift, request);

    expect(refused.body).toMatchObject({
      code: qualityDecisionErrors.heldStockNotCovered.code,
      fields: [{ message: expect.stringContaining('105 MTR / 100 MTR') }],
    });
    expect((await fabricIn(shift, 'quality_hold'))?.onHand.value).toBe('105');
    expect(await fabricIn(shift, 'available')).toBeUndefined();

    await adjustHeldFabric(shift, '-5');
    expect((await release(shift, request)).status).toBe(200);
    expect((await fabricIn(shift, 'available'))?.onHand.value).toBe('100');
  });

  it('#900 TC2 releases one of two receipts that share a stock key and leaves the other on hold for its own request', async () => {
    const shift = await startShift();
    await confirmedFabricReceipt(host, shift, 'No expected fabric receipt.');
    const firstRequest = await fabricRequestRead(host, shift, 'No fabric request.');
    await receiveUnannouncedFabric(shift);
    expect((await fabricIn(shift, 'quality_hold'))?.onHand.value).toBe('160');

    expect((await release(shift, firstRequest)).status).toBe(200);

    expect((await fabricIn(shift, 'quality_hold'))?.onHand.value).toBe('60');
    expect((await fabricIn(shift, 'available'))?.onHand.value).toBe('100');
  });

  it('#1185 TC1 refuses a release that would take the stock another receipt still holds, and allows it once the missing stock is back', async () => {
    const shift = await startShift();
    await confirmedFabricReceipt(host, shift, 'No expected fabric receipt.');
    const firstRequest = await fabricRequestRead(host, shift, 'No fabric request.');
    await receiveUnannouncedFabric(shift);
    await adjustHeldFabric(shift, '-60');

    const refused = await release(shift, firstRequest);

    expect(refused.body).toMatchObject({
      code: qualityDecisionErrors.heldStockShort.code,
      fields: [{ message: expect.stringContaining('100 MTR / 160 MTR') }],
    });
    expect((await fabricIn(shift, 'quality_hold'))?.onHand.value).toBe('100');
    expect(await fabricIn(shift, 'available')).toBeUndefined();

    await adjustHeldFabric(shift, '60');
    expect((await release(shift, firstRequest)).status).toBe(200);
    expect((await fabricIn(shift, 'quality_hold'))?.onHand.value).toBe('60');
  });

  /** Receives the 60 m of the open order that no expected receipt announces, into the same place and lot. */
  async function receiveUnannouncedFabric(shift: InspectionShift): Promise<void> {
    const orders = await Promise.all(
      shift.seeded.purchaseOrderIds.map((purchaseOrderId) =>
        step<{
          supplier: { id: string };
          lines: {
            lineId: string;
            item: { code: string };
            orderedQuantity: { value: string; unit: string };
          }[];
        }>(shift, {
          method: 'GET',
          path: `/v1/purchasing/purchase-orders/${purchaseOrderId}`,
          bearer: shift.clerk,
        }),
      ),
    );
    const order = orders.find((candidate) =>
      candidate.lines.some(
        (line) => line.item.code === FABRIC_CODE && line.orderedQuantity.value === '60',
      ),
    );
    const line = order?.lines.find((candidate) => candidate.item.code === FABRIC_CODE);
    if (!order || !line) {
      throw new Error('The demo has no open order of 60 m of fabric.');
    }
    const draft = await host.saveDraftReceipt(shift, {
      bearer: shift.clerk,
      supplierId: order.supplier.id,
      expectedReceiptId: null,
      lines: [
        {
          lineId: null,
          purchaseOrderLineId: line.lineId,
          countedQuantity: line.orderedQuantity,
          toLocationId: locationIdOf(shift, 'QUA-01'),
          lot: { code: 'WOV-LOT-2', attributes: [] },
          units: [],
          discrepancies: [],
        },
      ],
    });
    await host.confirmReceipt(shift, shift.clerk, draft);
  }
});
