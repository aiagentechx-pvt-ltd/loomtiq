import 'reflect-metadata';
import { expectedReceiptDetailSchema, stockPageSchema, type StockLine } from '@loomtiq/contracts';
import { readItemsTrackedByLot } from '@loomtiq/inventory';
import { orgScopeResolver } from '@loomtiq/org';
import { withScopedTransaction } from '@loomtiq/tenancy';
import { useTestDatabase } from '@loomtiq/testing';
import { demoItems } from '../demo/seed-data';
import { locationIdOf, useInspectionHost, type InspectionShift } from './inspection-host-support';

const database = useTestDatabase();
const WOVEN_FABRIC = 'FAB-WOV-01';
const TWILL_FABRIC = 'FAB-TWL-01';
const POPLIN_FABRIC = 'FAB-POP-01';

describe('#1417 the lots of a freshly seeded demo', () => {
  const { step, startShift } = useInspectionHost(database);

  async function stockAt(
    shift: InspectionShift,
    at: { itemCode: string; locationCode: string },
  ): Promise<StockLine[]> {
    const page = await step(shift, {
      method: 'GET',
      path: `/v1/inventory/stock?itemId=${shift.seeded.itemIds[at.itemCode]}&locationId=${locationIdOf(shift, at.locationCode)}`,
      bearer: shift.owner,
    });
    return stockPageSchema.parse(page).rows;
  }

  it('#1417 TC2 tracks the fabrics by lot, and no other item', async () => {
    const shift = await startShift();
    const auth = { ...shift.ownerIdentity, assignment: { level: 'corporate' as const } };

    const trackedByLot = await withScopedTransaction(
      database.app,
      auth,
      orgScopeResolver(database.app),
      (tx) => readItemsTrackedByLot(tx, Object.values(shift.seeded.itemIds)),
    );

    const trackedCodes = demoItems
      .map(({ code }) => code)
      .filter((code) => trackedByLot.get(shift.seeded.itemIds[code] ?? ''));
    expect(trackedCodes).toEqual([WOVEN_FABRIC, TWILL_FABRIC, POPLIN_FABRIC]);
  });

  it('#1417 TC3 keeps the opening stock of the woven fabric in a named lot', async () => {
    const shift = await startShift();

    const stock = await stockAt(shift, { itemCode: WOVEN_FABRIC, locationCode: 'STO-A1' });

    expect(stock.map(({ lot }) => lot?.code)).toEqual(['WOV-LOT-1']);
  });

  it('#1417 TC4 keeps each roll at the inspection area in the lot its delivery declared', async () => {
    const shift = await startShift();

    const rolls = await stockAt(shift, { itemCode: TWILL_FABRIC, locationCode: 'INS-01' });

    expect(rolls.map(({ lot }) => lot?.code)).toEqual(['TWL-LOT-2', 'TWL-LOT-2', 'TWL-LOT-2']);
  });

  it('#1417 TC6 announces the supplier lot of the woven fabric on the first delivery', async () => {
    const shift = await startShift();

    const delivery = await step(shift, {
      method: 'GET',
      path: `/v1/purchasing/expected-receipts/${shift.seeded.expectedReceiptIds[0]}`,
      bearer: shift.clerk,
    });

    const fabricLine = expectedReceiptDetailSchema
      .parse(delivery)
      .lines.find(({ item }) => item.code === WOVEN_FABRIC);
    expect(fabricLine?.supplierLotCode).toBe('WOV-LOT-2');
  });
});
