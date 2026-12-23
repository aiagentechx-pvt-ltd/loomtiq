import 'reflect-metadata';
import { permissionKey } from '@loomtiq/auth';
import { masterPartyLimits } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { createItem } from '@loomtiq/master-data';
import { orgScopeResolver } from '@loomtiq/org';
import { listUnits } from '@loomtiq/reference';
import { useTestDatabase } from '@loomtiq/testing';
import { freshCatalogue, masterDeps, type SeedActor } from '../demo/seed-context';
import { buildModulePorts } from '../modules/ports';
import { registeredPermissions } from '../permissions';
import { locationIdOf, useInspectionHost, type InspectionShift } from './inspection-host-support';
import { confirmedOrder, firstSeededOrder } from './purchase-order-steps';

const database = useTestDatabase();

const RECEIPTS_PATH = '/v1/purchasing/expected-receipts';
/** One more than master data looks up at a time. */
const LINE_COUNT = masterPartyLimits.lookupIdsMax + 1;
const TEN_PIECES = { value: '10', unit: 'H87' };

function ownerOf(shift: InspectionShift): SeedActor {
  const { tenantId, userId } = shift.seeded;
  return {
    db: database.app,
    catalogue: freshCatalogue(),
    resolver: orgScopeResolver(database.app),
    auth: { tenantId, userId, assignment: { level: 'corporate' } },
    granted: new Set(registeredPermissions.map(permissionKey)),
    actorLabel: userId,
  };
}

/** Creates an item counted in pieces for each line, and returns their ids. */
async function itemsForEveryLine(shift: InspectionShift): Promise<string[]> {
  const owner = ownerOf(shift);
  const units = await listUnits(owner, { status: 'active', page: 1, pageSize: 100 });
  const piece = units.rows.find((unit) => unit.code === TEN_PIECES.unit);
  if (!piece) {
    throw new Error(`The demo has no unit ${TEN_PIECES.unit}.`);
  }
  const master = masterDeps(owner, buildModulePorts({ db: owner.db, resolver: owner.resolver }));
  const itemIds: string[] = [];
  for (let number = 1; number <= LINE_COUNT; number += 1) {
    const created = await createItem(master, {
      code: `TRIM-${number}`,
      name: `Trim ${number}`,
      baseUnitId: piece.id,
      baseDecimals: 0,
    });
    itemIds.push(created.data.id);
  }
  return itemIds;
}

describe('documents with more lines than one item lookup answers', () => {
  const { step, startShift, saveDraftReceipt } = useInspectionHost(database);

  const read = <T>(shift: InspectionShift, path: string) =>
    step<T>(shift, { method: 'GET', path, bearer: shift.owner });

  it('#1189 TC3 an order, its expected receipt, labels, gate pass and goods receipt all open', async () => {
    const shift = await startShift();
    const itemIds = await itemsForEveryLine(shift);
    const { supplier } = await firstSeededOrder(step, shift);
    const order = await confirmedOrder(step, shift, {
      supplierId: supplier.id,
      itemIds,
      quantityPerLine: TEN_PIECES,
    });
    expect(order.lines.map((line) => line.item.id)).toEqual(itemIds);

    const { expectedReceiptId, version } = await step<{
      expectedReceiptId: string;
      version: number;
    }>(shift, {
      method: 'POST',
      path: RECEIPTS_PATH,
      bearer: shift.owner,
      body: {
        commandId: uuidv7(),
        expectedReceiptId: null,
        expectedVersion: null,
        supplierId: supplier.id,
        expectedArrivalDate: shift.seeded.businessDate,
        supplierDocumentRef: null,
        vehicleRef: null,
        replaces: null,
        source: null,
        lines: order.lines.map((line, index) => ({
          purchaseOrderLineId: line.lineId,
          quantity: TEN_PIECES,
          supplierLotCode: null,
          units: [
            {
              label: `BOX-${index + 1}`,
              typeKey: 'carton',
              lotCode: null,
              quantity: TEN_PIECES,
              netWeight: null,
              grossWeight: null,
              attributes: [],
            },
          ],
        })),
      },
    });
    const receiptPath = `${RECEIPTS_PATH}/${expectedReceiptId}`;
    await step(shift, {
      method: 'POST',
      path: `${receiptPath}/submit`,
      bearer: shift.owner,
      body: { commandId: uuidv7(), expectedReceiptId, expectedVersion: version },
    });
    const receipt = await read<{ lines: unknown[] }>(shift, receiptPath);
    const sheet = await read<{ labels: unknown[] }>(shift, `${receiptPath}/package-labels`);
    const pass = await read<{ lines: unknown[] }>(shift, `${receiptPath}/gate-pass`);
    const draft = await saveDraftReceipt(shift, {
      bearer: shift.owner,
      supplierId: supplier.id,
      expectedReceiptId,
      lines: order.lines.map((line) => ({
        lineId: null,
        purchaseOrderLineId: line.lineId,
        countedQuantity: TEN_PIECES,
        toLocationId: locationIdOf(shift, 'RCV-01'),
        lot: null,
        units: [],
        discrepancies: [],
      })),
    });
    const goodsReceiptPath = `/v1/purchasing/goods-receipts/${draft.goodsReceiptId}`;
    const goodsReceipt = await read<{ lines: unknown[] }>(shift, goodsReceiptPath);
    const packages = await read<{ rows: unknown[] }>(shift, `${goodsReceiptPath}/packages`);

    expect(receipt.lines).toHaveLength(LINE_COUNT);
    expect(sheet.labels).toHaveLength(LINE_COUNT);
    expect(pass.lines).toHaveLength(LINE_COUNT);
    expect(goodsReceipt.lines).toHaveLength(LINE_COUNT);
    expect(packages.rows).toHaveLength(LINE_COUNT);
  });
});
