import { uuidv7 } from '@loomtiq/db';
import { transferCommand } from '@loomtiq/inventory';
import { deriveCommandId } from '@loomtiq/write';
import { floor, kilograms } from './floor-command-fixture';
import { inventoryPorts, runInInventory, TODAY } from './inventory-fixture';
import { branchOf } from './order-fixture';
import { planner, publish, saveDraft, storedOrders } from './order-command-fixture';
import {
  byPercentage,
  colleague,
  items,
  orders,
  refusalOf,
  requestBy,
  variants,
} from './recipe-command-fixture';
import {
  decide,
  decisionsOf,
  inspectionRequests,
  REQUEST_KEY,
  wiredToQuality,
} from './quality-fixture';
import { database, home } from './recipe-fixture';
import { putDown, stockAt, trackByLot } from './stock-fixture';

const REPORTER_KEYS = ['production.output.save', 'inventory.production.save'];

let wired: Awaited<ReturnType<typeof wiredToQuality>>;
let orderId: string;

const made = (change: object = {}) => ({
  kind: 'made',
  itemId: items.made.id,
  quantity: kilograms('500'),
  toLocationId: wired.qualityId,
  lotCode: 'LOT_A',
  ...change,
});

/** Output that nobody inspects. */
const coProduct = () => ({
  ...made({ itemId: items.binder.id, quantity: kilograms('12'), lotCode: null }),
  toLocationId: wired.storeId,
});

const drum = (code: string, value: string, change: object = {}) =>
  made({ quantity: kilograms(value), handlingUnit: { code, typeKey: 'type_drum' }, ...change });

const reportOf = (...lines: readonly object[]) => ({
  commandId: uuidv7(),
  businessDate: TODAY,
  orderId,
  lines,
});

const report = (body: object, keys: readonly string[] = [...REPORTER_KEYS, REQUEST_KEY]) =>
  floor(wired.ports).reportOutput(requestBy(colleague(), keys), body);

/** What lies at a place: the lot, the quantity, and the status with its reason. */
const stockLinesAt = async (placeId: string) =>
  (await stockAt(placeId))
    .map(({ lot, onHand, status, statusReason }) =>
      [lot?.code ?? '-', onHand.value, status, statusReason ?? '-'].join(' '),
    )
    .sort();

async function expectNothingPosted() {
  expect(await stockLinesAt(wired.qualityId)).toEqual([]);
  expect(await stockLinesAt(wired.storeId)).toEqual([]);
  expect(await inspectionRequests()).toEqual([]);
  expect(await storedOrders()).toMatchObject([{ status: 'released', version: 2 }]);
}

async function releaseOrderBy(version: { recipeVersionId: string; variantId: string | null }) {
  const draft = await saveDraft(wired, version);
  const { data: released } = await orders(wired.ports).release(planner(), draft);
  return released.orderId;
}

/** Releases an order that makes the inspected item, or its variant, and a co-product nobody inspects. Gives its recipe version. */
async function releaseOrder(variantId: string | null = null): Promise<string> {
  const main = { ...byPercentage.outputs[0], variantId };
  const expected = { kind: 'share', percent: '0.5' };
  const { recipeVersionId } = await publish({
    recipe: { kind: 'new', outputItemId: items.made.id, outputVariantId: variantId },
    outputs: [main, { role: 'co_product', itemId: items.binder.id, expected }],
  });
  orderId = await releaseOrderBy({ recipeVersionId, variantId });
  return recipeVersionId;
}

beforeEach(async () => {
  await database.reset();
  wired = await wiredToQuality([items.made.id]);
});

describe('holding the output of an order for its inspection', () => {
  let recipeVersionId: string;

  beforeEach(async () => {
    await trackByLot(items.made.id);
    recipeVersionId = await releaseOrder();
  });

  it('#1510 TC1 posts it on hold in a quality place, with a request for its lot', async () => {
    const { data: reported } = await report(reportOf(made()));
    expect(await stockLinesAt(wired.qualityId)).toEqual(['LOT_A 500 quality_hold awaiting_qc']);
    const [stock] = await stockAt(wired.qualityId);
    const requests = await inspectionRequests();
    expect(requests).toMatchObject([
      {
        id: reported.inspectionRequestIds[0],
        state: 'ready',
        source: 'production_output',
        sourceModule: 'production',
        sourceType: 'production_order',
        sourceId: orderId,
        itemId: items.made.id,
        variantId: null,
        stockKeyId: stock?.stockKeyId,
        lotCode: 'LOT_A',
        lotValue: '500',
        lotUnit: 'KGM',
      },
    ]);
    expect(reported.inspectionRequestIds).toHaveLength(1);
  });

  it('#1510 TC1 refuses a place that is not a quality place, with nothing posted', async () => {
    const body = reportOf(coProduct(), made({ toLocationId: wired.storeId }));
    expect(await refusalOf(report(body))).toMatchObject({
      fields: [{ field: 'lines.1.toLocationId' }],
    });
    await expectNothingPosted();
  });

  it('#1510 TC1 refuses output without a lot, with nothing posted', async () => {
    const body = reportOf(coProduct(), made({ lotCode: null }));
    expect(await refusalOf(report(body))).toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'lines.1.lotCode' }],
    });
    await expectNothingPosted();
  });

  it('#1510 TC1 lets quality release all of it', async () => {
    const { data: reported } = await report(reportOf(made(), made()));
    const [requestId = ''] = reported.inspectionRequestIds;
    await decide(requestId, 'release');
    expect(await stockLinesAt(wired.qualityId)).toEqual(['LOT_A 1000 available -']);
  });

  it('#1510 TC2 opens no request for output that needs no inspection', async () => {
    const { data: reported } = await report(reportOf(coProduct()), REPORTER_KEYS);
    expect(reported.inspectionRequestIds).toEqual([]);
    expect(await stockLinesAt(wired.storeId)).toEqual(['- 12 available -']);
    expect(await inspectionRequests()).toEqual([]);
  });

  it('#1510 TC3 opens a new request for the whole lot after quality asked to adjust it', async () => {
    const { data: first } = await report(reportOf(made()));
    const [firstId = ''] = first.inspectionRequestIds;
    await decide(firstId, 'adjust');
    const { data: second } = await report(reportOf(made({ quantity: kilograms('20') })));
    expect(await inspectionRequests()).toMatchObject([
      { id: firstId, state: 'decided', lotValue: '500' },
      { id: second.inspectionRequestIds[0], state: 'ready', lotValue: '520' },
    ]);
    expect(await decisionsOf(firstId)).toMatchObject([{ action: 'adjust', state: 'recorded' }]);
  });

  it('#1510 TC3 opens a request of its own for the rest of the lot at another place', async () => {
    const { data: first } = await report(reportOf(made()));
    const [firstId = ''] = first.inspectionRequestIds;
    await decide(firstId, 'adjust');
    const added = made({ quantity: kilograms('20'), toLocationId: wired.otherQualityId });
    const { data: second } = await report(reportOf(added));
    expect(second.inspectionRequestIds).toHaveLength(2);
    expect((await inspectionRequests()).slice(1)).toMatchObject([
      { state: 'ready', lotValue: '20' },
      { state: 'ready', lotValue: '500' },
    ]);
  });

  it('#1510 TC3 refuses the output of another order into a lot to adjust', async () => {
    const { data: first } = await report(reportOf(made()));
    await decide(first.inspectionRequestIds[0] ?? '', 'adjust');
    const otherOrderId = await releaseOrderBy({ recipeVersionId, variantId: null });
    const body = { ...reportOf(made({ quantity: kilograms('20') })), orderId: otherOrderId };
    expect(await refusalOf(report(body))).toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'lines.0.lotCode', message: expect.stringContaining('PO-00001') }],
    });
    expect(await stockLinesAt(wired.qualityId)).toEqual(['LOT_A 500 quality_hold awaiting_qc']);
    expect(await inspectionRequests()).toHaveLength(1);
  });

  it('#1510 TC1 asks for the quantity in the unit of the item', async () => {
    await report(reportOf(made({ quantity: { value: '2500', unit: 'GRM' } })));
    expect(await inspectionRequests()).toMatchObject([{ lotValue: '2.5', lotUnit: 'KGM' }]);
  });

  it('#1510 TC4 opens one request when the same report is sent again', async () => {
    const body = reportOf(made());
    const first = await report(body);
    expect(await report(body)).toEqual(first);
    expect(await inspectionRequests()).toHaveLength(1);
    expect(wired.opened.map(({ commandId }) => commandId)).toEqual([
      deriveCommandId(body.commandId, 'inspection_request:lines.0'),
    ]);
  });

  it('#1510 TC6 refuses a second part of a lot while its request is open, with the number of the request', async () => {
    await report(reportOf(made()));
    const body = reportOf(coProduct(), made({ quantity: kilograms('20') }));
    expect(await refusalOf(report(body))).toMatchObject({
      code: 'stock_key_under_inspection',
      fields: [{ field: 'lines.1', message: expect.stringContaining('INSP-00001') }],
    });
    expect(await stockLinesAt(wired.qualityId)).toEqual(['LOT_A 500 quality_hold awaiting_qc']);
    expect(await stockLinesAt(wired.storeId)).toEqual([]);
    expect(await inspectionRequests()).toHaveLength(1);
  });

  it('#1510 TC6 takes a second part of the lot at another quality place', async () => {
    await report(reportOf(made()));
    await report(reportOf(made({ toLocationId: wired.otherQualityId })));
    expect(await inspectionRequests()).toMatchObject([{ lotValue: '500' }, { lotValue: '500' }]);
  });

  /** Moves held stock of the lot to the other quality place, as a person does it in inventory. */
  async function moveHeldLot() {
    const [held] = await stockAt(wired.qualityId);
    const { onHand, stockKeyId } = held ?? {};
    await runInInventory(transferCommand({ branchId: branchOf(home()), ports: inventoryPorts }), {
      businessDate: TODAY,
      lines: [{ stockKeyId, quantity: onHand, toLocationId: wired.otherQualityId }],
    });
  }

  it('#1965 TC1 refuses a second part of a lot onto stock that was moved while its request is open', async () => {
    await report(reportOf(made()));
    await moveHeldLot();
    const added = made({ quantity: kilograms('20'), toLocationId: wired.otherQualityId });
    expect(await refusalOf(report(reportOf(coProduct(), added)))).toMatchObject({
      code: 'stock_key_under_inspection',
      fields: [{ field: 'lines.1', message: expect.stringContaining('LOT_A') }],
    });
    expect(await stockLinesAt(wired.otherQualityId)).toEqual([
      'LOT_A 500 quality_hold awaiting_qc',
    ]);
    expect(await stockLinesAt(wired.storeId)).toEqual([]);
    expect(await inspectionRequests()).toHaveLength(1);
  });

  it('#1965 TC3 asks for all of an adjusted lot at the place it was moved to', async () => {
    const { data: first } = await report(reportOf(made()));
    await decide(first.inspectionRequestIds[0] ?? '', 'adjust');
    await moveHeldLot();
    const added = made({ quantity: kilograms('20'), toLocationId: wired.otherQualityId });
    await report(reportOf(added));
    expect(await inspectionRequests()).toMatchObject([
      { state: 'decided', lotValue: '500' },
      { state: 'ready', lotValue: '520' },
    ]);
  });

  it('#1965 TC2 asks only for the new part of a lot at a place that nothing was moved to', async () => {
    await report(reportOf(made()));
    await moveHeldLot();
    const { data: second } = await report(
      reportOf(made({ quantity: kilograms('20'), toLocationId: wired.thirdQualityId })),
    );
    expect(second.inspectionRequestIds).toHaveLength(1);
    expect((await inspectionRequests()).slice(1)).toMatchObject([{ lotValue: '20' }]);
  });

  it('#1510 needs the right to request an inspection', async () => {
    await expect(report(reportOf(made()), REPORTER_KEYS)).rejects.toThrow(REQUEST_KEY);
    await expectNothingPosted();
  });
});

describe('holding output in handling units', () => {
  beforeEach(async () => {
    await trackByLot(items.made.id, { inDrums: true });
    await releaseOrder();
  });

  it('#1510 TC1 opens one request for each lot, with its handling units', async () => {
    const { data: reported } = await report(
      reportOf(
        drum('DRUM-1', '200'),
        drum('DRUM-2', '50', { lotCode: 'LOT_B' }),
        drum('DRUM-3', '180.5', { toLocationId: wired.otherQualityId }),
      ),
    );
    expect(reported.inspectionRequestIds).toHaveLength(2);
    expect(await inspectionRequests()).toMatchObject([
      { lotCode: 'LOT_A', lotValue: '380.5', stockKeyId: null },
      { lotCode: 'LOT_B', lotValue: '50', stockKeyId: null },
    ]);
    expect(wired.opened[0]?.stockKeys).toMatchObject([
      { handlingUnitCode: 'DRUM-1', quantity: kilograms('200') },
      { handlingUnitCode: 'DRUM-3', quantity: kilograms('180.5') },
    ]);
  });

  it('#1510 TC1 lets quality release every handling unit of the lot', async () => {
    const { data: reported } = await report(reportOf(drum('DRUM-1', '200'), drum('DRUM-2', '180')));
    const [requestId = ''] = reported.inspectionRequestIds;
    await decide(requestId, 'release');
    expect(await stockLinesAt(wired.qualityId)).toEqual([
      'LOT_A 180 available -',
      'LOT_A 200 available -',
    ]);
  });
});

describe('adding to handling units of a lot', () => {
  beforeEach(async () => {
    await trackByLot(items.made.id, { inDrums: true });
    await releaseOrder();
  });

  it.each([
    ['one of its handling units', 'DRUM-1', { 'DRUM-1': '220', 'DRUM-2': '180' }],
    ['a new handling unit', 'DRUM-3', { 'DRUM-3': '20', 'DRUM-1': '200', 'DRUM-2': '180' }],
  ])(
    '#1510 TC3 asks for the whole lot again when an adjustment adds to %s',
    async (_where, code, expected) => {
      const { data: first } = await report(reportOf(drum('DRUM-1', '200'), drum('DRUM-2', '180')));
      await decide(first.inspectionRequestIds[0] ?? '', 'adjust');
      const { data: second } = await report(reportOf(drum(code, '20')));
      expect(second.inspectionRequestIds).toHaveLength(1);
      const asked = wired.opened[1]?.stockKeys.map(({ handlingUnitCode, quantity }) => [
        handlingUnitCode,
        quantity.value,
      ]);
      expect(Object.fromEntries(asked ?? [])).toEqual(expected);
      expect((await inspectionRequests())[1]).toMatchObject({ lotValue: '400' });
    },
  );

  it('#1510 TC3 leaves out stock of the lot that is on hold, but not for its inspection', async () => {
    const { data: first } = await report(reportOf(drum('DRUM-1', '200')));
    await decide(first.inspectionRequestIds[0] ?? '', 'adjust');
    await putDown(items.made.id, wired.qualityId, {
      value: '180',
      status: 'quality_hold',
      lot: { code: 'LOT_A' },
      handlingUnit: { code: 'DRUM-2', typeKey: 'type_drum' },
    });
    await report(reportOf(drum('DRUM-3', '20')));
    expect(wired.opened[1]?.stockKeys.map(({ handlingUnitCode }) => handlingUnitCode)).toEqual([
      'DRUM-3',
      'DRUM-1',
    ]);
  });

  it('#1510 asks once for the rest of all the lots it reports', async () => {
    await report(
      reportOf(
        drum('DRUM-1', '20'),
        drum('DRUM-2', '20'),
        drum('DRUM-3', '20', { lotCode: 'LOT_B' }),
      ),
    );
    expect(wired.asked).toHaveLength(1);
    expect(wired.asked[0]?.map(({ lotCode }) => lotCode)).toEqual(['LOT_A', 'LOT_B']);
  });

  it('#1510 TC1 names a handling unit once when two lines go into it', async () => {
    await report(reportOf(drum('DRUM-1', '200'), drum('DRUM-1', '30')));
    expect(wired.opened[0]?.stockKeys).toMatchObject([
      { handlingUnitCode: 'DRUM-1', quantity: kilograms('230') },
    ]);
  });

  it('#1510 TC6 shows the refusal on every line of the lot it may be about', async () => {
    await report(reportOf(drum('DRUM-1', '200')));
    const body = reportOf(drum('DRUM-4', '50'), drum('DRUM-1', '30'));
    expect(await refusalOf(report(body))).toMatchObject({
      code: 'stock_key_under_inspection',
      fields: [{ field: 'lines.0' }, { field: 'lines.1' }],
    });
  });
});

describe('holding output of a variant', () => {
  it('#1510 TC5 asks for the inspection of the variant', async () => {
    await trackByLot(items.made.id);
    const variantId = variants.ofMade.id;
    await releaseOrder(variantId);
    await report(reportOf(made({ variantId })));
    expect(await inspectionRequests()).toMatchObject([{ itemId: items.made.id, variantId }]);
  });
});
