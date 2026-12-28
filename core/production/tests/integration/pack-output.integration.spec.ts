import { uuidv7 } from '@loomtiq/db';
import {
  readLotInputs,
  readMovements,
  receiveStockCommand,
  transferCommand,
  type InventoryPorts,
} from '@loomtiq/inventory';
import { countingDatabase, type CountingDatabase } from '@loomtiq/testing';
import { deriveCommandId, WriteError, WriteErrorCode } from '@loomtiq/write';
import { FloorController } from '../../api/floor.controller';
import type { ProductionPorts } from '../../index';
import {
  floor,
  kilograms,
  reportBody,
  storedDispensings,
  storedLines,
} from './floor-command-fixture';
import {
  createPlace,
  inventoryPorts,
  inventoryReader,
  runInInventory,
  TODAY,
} from './inventory-fixture';
import { planner, saveDraft, storedEvents, storedOrders } from './order-command-fixture';
import { branchOf } from './order-fixture';
import { pieces, releasePackedOrder } from './packed-order-fixture';
import { decide, inspectionRequests, REQUEST_KEY, wiredToQuality } from './quality-fixture';
import {
  byPercentage,
  catalogue,
  colleague,
  items,
  orders,
  refusalOf,
  requestBy,
} from './recipe-command-fixture';
import { database, home } from './recipe-fixture';
import { expectLotDate, moveStock, putDown, stockAt, trackByLot } from './stock-fixture';

const PACKER_KEYS = [
  'production.output.save',
  'inventory.production.save',
  'inventory.transfer.save',
  REQUEST_KEY,
];
const YESTERDAY = '2027-01-09';

let wired: Awaited<ReturnType<typeof wiredToQuality>>;
let orderId: string;

const reportOf = (lines: readonly object[], change: object = {}) =>
  reportBody(orderId, lines, change);

const report = (body: object, ports: ProductionPorts = wired.ports) =>
  floor(ports).reportOutput(requestBy(colleague(), PACKER_KEYS), body);

/** Reports 500 kg of bulk into a lot, made the day before, and gives its stock key. */
async function makeBulk(change: object = {}): Promise<string> {
  const made = {
    kind: 'made',
    itemId: items.made.id,
    quantity: kilograms('500'),
    toLocationId: wired.storeId,
    lotCode: 'LOT_A',
    ...change,
  };
  await report(reportOf([made], { businessDate: YESTERDAY }));
  const found = (await stockAt(made.toLocationId)).find(({ lot }) => lot?.code === made.lotCode);
  if (found === undefined) {
    throw new Error('the bulk did not come in');
  }
  return found.stockKeyId;
}

const dispense = (body: object) =>
  floor(wired.ports).dispense(
    requestBy(colleague(), ['production.dispensing.save', 'inventory.production.save']),
    { commandId: uuidv7(), businessDate: TODAY, ...body },
  );

/** Labels at the production place. */
const bringLabels = (value: string) =>
  putDown(items.label.id, wired.placeId, { value, unit: 'H87' });

const packed = (stockKeyId: string, change: object = {}) => ({
  kind: 'packed',
  itemId: items.packed.id,
  bulk: { stockKeyId, quantity: kilograms('400.5') },
  materials: [],
  pieces: [{ toLocationId: wired.storeId, quantity: pieces('800') }],
  ...change,
});

/** Pieces of the packed item in a lot with the code and the date of the bulk, which nobody filled from it. */
const foreignPieces = {
  value: '5',
  unit: 'H87',
  lot: { code: 'LOT_A', manufactureDate: YESTERDAY },
};

const putPiecesDown = () => putDown(items.packed.id, wired.storeId, foreignPieces);

async function receivePieces(sourceDocument: object): Promise<void> {
  const { value, unit, lot } = foreignPieces;
  await runInInventory(receiveStockCommand({ branchId: branchOf(home()), ports: inventoryPorts }), {
    businessDate: TODAY,
    sourceDocument,
    lines: [
      {
        itemId: items.packed.id,
        variantId: null,
        quantity: { value, unit },
        toLocationId: await createPlace('storage', 'STORE-2'),
        lot,
      },
    ],
  });
}

/** A second order of the same recipe, packed the same way. */
async function releaseAnotherPackedOrder(): Promise<string> {
  const [first] = await storedOrders();
  const draft = await saveDraft(wired, {
    recipeVersionId: first?.recipeVersionId ?? '',
    packedOutputs: [{ itemId: items.packed.id, quantity: pieces('800') }],
  });
  const { data: released } = await orders(wired.ports).release(planner(), draft);
  return released.orderId;
}

const refusedAt = (field: string) =>
  new WriteError(WriteErrorCode.invalid, 'Refused.', { fields: [{ field, message: 'Refused.' }] });

/** What lies at a place: the item, the lot and the quantity. */
const contentOf = async (placeId: string) =>
  (await stockAt(placeId))
    .map(({ item, lot, onHand }) => `${item.code} ${lot?.code ?? '-'} ${onHand.value}`)
    .sort();

const labelLineId = async () =>
  (await storedLines()).find(({ itemId }) => itemId === items.label.id)?.id;

async function typesOf(movementIds: readonly string[]) {
  const { rows } = await readMovements(inventoryReader(), {});
  return movementIds.map((id) => rows.find(({ movementId }) => movementId === id)?.movementType);
}

const lotIdOf = async (placeId: string, lotCode: string) =>
  (await stockAt(placeId)).find(
    ({ item, lot }) => item.id === items.packed.id && lot?.code === lotCode,
  )?.lot?.id ?? '';

/** Nobody inspects anything, unless a test says so. */
async function setUp(toInspect: readonly string[] = [], { inDrums = false } = {}) {
  wired = await wiredToQuality(toInspect);
  await trackByLot(items.made.id, { inDrums });
  await trackByLot(items.packed.id);
}

beforeEach(async () => {
  await database.reset();
});

describe('packing the output of an order', () => {
  beforeEach(async () => {
    await setUp();
    orderId = await releasePackedOrder(wired);
  });

  it('#1512 TC1 fills pieces from the bulk, into a lot with its code and its manufacture date', async () => {
    const stockKeyId = await makeBulk();
    const { data: reported } = await report(reportOf([packed(stockKeyId)]));
    expect(reported).toMatchObject({ orderId, status: 'in_progress', inspectionRequestIds: [] });
    expect(await contentOf(wired.storeId)).toEqual(['MADE LOT_A 99.5', 'PACKED LOT_A 800']);
    expect(await contentOf(wired.placeId)).toEqual([]);
    const lot = { itemId: items.packed.id, code: 'LOT_A', unit: 'H87' };
    await expectLotDate(lot, YESTERDAY);
  });

  it('#1512 TC2 moves the bulk to the production place first, with the order as its document', async () => {
    const stockKeyId = await makeBulk();
    const { data: reported } = await report(reportOf([packed(stockKeyId)]));
    expect(await typesOf(reported.movementIds)).toEqual(['transfer', 'production']);
    const { rows } = await readMovements(inventoryReader(), {});
    const documents = reported.movementIds.map(
      (id) => rows.find(({ movementId }) => movementId === id)?.sourceDocument,
    );
    const order = { type: 'production_order', id: orderId };
    expect(documents).toMatchObject([order, order]);
  });

  it('#1512 TC2 moves nothing when the bulk lies at the production place', async () => {
    const stockKeyId = await makeBulk({ toLocationId: wired.placeId });
    const { data: reported } = await report(reportOf([packed(stockKeyId)]));
    expect(await typesOf(reported.movementIds)).toEqual(['production']);
    expect(await contentOf(wired.placeId)).toEqual(['MADE LOT_A 99.5']);
  });

  it('#1512 TC3 consumes the materials by count, against their lines', async () => {
    const stockKeyId = await makeBulk();
    const labels = await bringLabels('805');
    const orderLineId = await labelLineId();
    const materials = [{ orderLineId, stockKeyId: labels, quantity: pieces('803') }];
    const { data: reported } = await report(reportOf([packed(stockKeyId, { materials })]));
    expect(await contentOf(wired.placeId)).toEqual(['LABEL - 2']);
    expect(await storedDispensings()).toMatchObject([
      {
        orderLineId,
        stockKeyId: labels,
        quantityValue: '803.000000',
        quantityUnit: 'H87',
        movementId: reported.movementIds[1],
      },
    ]);
  });

  it('#1512 TC3 judges the total of a line over all the materials of the report', async () => {
    const stockKeyId = await makeBulk();
    const labels = await bringLabels('900');
    const orderLineId = await labelLineId();
    const take = (count: string) => ({
      orderLineId,
      stockKeyId: labels,
      quantity: pieces(count),
    });
    const body = reportOf([packed(stockKeyId, { materials: [take('800'), take('9')] })]);
    expect(await refusalOf(report(body))).toMatchObject({
      code: 'order_line_above_limit',
      fields: [{ field: 'lines.0.materials.1.quantity' }],
    });
    expect(await contentOf(wired.storeId)).toEqual(['MADE LOT_A 500']);
    expect(await storedDispensings()).toEqual([]);
  });

  it.each([
    ['the bulk line', () => items.made.id],
    ['a line of the recipe of the order itself', () => items.binder.id],
  ])('#1512 TC3 refuses a material for %s', async (_case, itemIdOfLine) => {
    const stockKeyId = await makeBulk();
    const labels = await bringLabels('10');
    const line = (await storedLines()).find(({ itemId }) => itemId === itemIdOfLine());
    const materials = [{ orderLineId: line?.id, stockKeyId: labels, quantity: pieces('1') }];
    expect(await refusalOf(report(reportOf([packed(stockKeyId, { materials })])))).toMatchObject({
      fields: [{ field: 'lines.0.materials.0.orderLineId' }],
    });
  });

  it('#1512 TC3 refuses a material that is still in the store', async () => {
    const stockKeyId = await makeBulk();
    const labels = await putDown(items.label.id, wired.storeId, { value: '800', unit: 'H87' });
    const orderLineId = await labelLineId();
    const materials = [{ orderLineId, stockKeyId: labels, quantity: pieces('800') }];
    expect(await refusalOf(report(reportOf([packed(stockKeyId, { materials })])))).toMatchObject({
      fields: [{ field: 'lines.0.materials.0.stockKeyId' }],
    });
  });

  it('#1512 TC4 works out the loss of the lot and posts nothing for it', async () => {
    const stockKeyId = await makeBulk({ toLocationId: wired.placeId });
    const { data: reported } = await report(reportOf([packed(stockKeyId)]));
    expect(reported.packingUse).toEqual([
      {
        kind: 'compared',
        bulkLot: { id: expect.any(String), code: 'LOT_A' },
        expected: kilograms('400.000'),
        consumed: kilograms('400.5'),
        loss: kilograms('0.5'),
      },
    ]);
    expect(reported.movementIds).toHaveLength(1);
  });

  it('#1512 TC5 packs from the lot until nothing is left of it', async () => {
    const stockKeyId = await makeBulk();
    const half = packed(stockKeyId, {
      bulk: { stockKeyId, quantity: kilograms('250') },
      pieces: [{ toLocationId: wired.storeId, quantity: pieces('498') }],
    });
    await report(reportOf([half]));
    const { data: second } = await report(reportOf([half]));
    expect(second.packingUse).toMatchObject([
      { expected: kilograms('498.000'), consumed: kilograms('500'), loss: kilograms('2') },
    ]);
    expect(await contentOf(wired.storeId)).toEqual(['PACKED LOT_A 996']);
    expect(await refusalOf(report(reportOf([half])))).toMatchObject({
      fields: [{ field: expect.stringMatching(/^lines\.0\.bulk/) }],
    });
  });

  it('#1512 TC6 makes each bulk lot the input of its own pieces alone', async () => {
    const lotA = await makeBulk();
    const lotB = await makeBulk({ lotCode: 'LOT_B' });
    const { data: reported } = await report(reportOf([packed(lotA), packed(lotB)]));
    expect(await typesOf(reported.movementIds)).toEqual(['transfer', 'production', 'production']);
    for (const code of ['LOT_A', 'LOT_B']) {
      const lotId = await lotIdOf(wired.storeId, code);
      const found = await readLotInputs(inventoryReader(), lotId);
      const ofItsReport = found?.inputs.filter(({ level }) => level === 'by_report');
      expect(ofItsReport?.map(({ item, lot }) => [item.code, lot?.code])).toEqual([['MADE', code]]);
    }
  });

  it('#1512 TC7 posts once when the same report is sent again', async () => {
    const stockKeyId = await makeBulk();
    const body = reportOf([packed(stockKeyId)]);
    const sent: string[] = [];
    const listening: ProductionPorts = {
      ...wired.ports,
      transferStock: (call) => {
        sent.push(call.command.commandId);
        return wired.ports.transferStock(call);
      },
      reportProduction: (call) => {
        sent.push(call.command.commandId);
        return wired.ports.reportProduction(call);
      },
    };
    const first = await report(body, listening);
    expect(await report(body, listening)).toEqual(first);
    expect(sent).toEqual([
      deriveCommandId(body.commandId, 'move_bulk'),
      deriveCommandId(body.commandId, 'report_packed:lines.0'),
    ]);
    expect(await contentOf(wired.storeId)).toEqual(['MADE LOT_A 99.5', 'PACKED LOT_A 800']);
  });

  it('#1512 posts made and packed lines of one report, the made ones first', async () => {
    const stockKeyId = await makeBulk({ toLocationId: wired.placeId });
    const made = {
      kind: 'made',
      itemId: items.made.id,
      quantity: kilograms('20'),
      toLocationId: wired.placeId,
      lotCode: 'LOT_A',
    };
    const bulk = { stockKeyId, quantity: kilograms('515') };
    const { data: reported } = await report(reportOf([packed(stockKeyId, { bulk }), made]));
    expect(reported.movementIds).toHaveLength(2);
    expect(await contentOf(wired.placeId)).toEqual(['MADE LOT_A 5']);
  });

  it('#1512 locks all the stock once, before the first posting', async () => {
    const stockKeyId = await makeBulk();
    const calls: string[] = [];
    const listening: ProductionPorts = {
      ...wired.ports,
      lockStockToProduce: (...call) => {
        calls.push('lock');
        return wired.ports.lockStockToProduce(...call);
      },
      transferStock: (call) => {
        calls.push('move');
        return wired.ports.transferStock(call);
      },
      reportProduction: (call) => {
        calls.push('report');
        return wired.ports.reportProduction(call);
      },
    };
    await report(
      reportOf([
        packed(stockKeyId),
        packed(stockKeyId, {
          bulk: { stockKeyId, quantity: kilograms('50') },
          pieces: [{ toLocationId: wired.storeId, quantity: pieces('100') }],
        }),
      ]),
      listening,
    );
    expect(calls).toEqual(['lock', 'move', 'report', 'report']);
  });

  it('#1512 starts a released order with the packing, not with the move of its bulk', async () => {
    const stockKeyId = await putDown(items.made.id, wired.storeId, {
      value: '500',
      lot: { code: 'LOT_OLD' },
    });
    const { data: reported } = await report(reportOf([packed(stockKeyId)]));
    expect(await storedOrders()).toMatchObject([{ status: 'in_progress' }]);
    expect((await storedEvents()).slice(2)).toMatchObject([
      { reason: 'first_output', movementId: reported.movementIds[1] },
    ]);
  });

  it('#1512 shows at the bulk what inventory refuses to move or to use up', async () => {
    const inStore = await makeBulk();
    const tooMuch = (stockKeyId: string) =>
      reportOf([packed(stockKeyId, { bulk: { stockKeyId, quantity: kilograms('501') } })]);
    expect(await refusalOf(report(tooMuch(inStore)))).toMatchObject({
      fields: [{ field: 'lines.0.bulk' }],
    });
    const atTheLine = await makeBulk({ toLocationId: wired.placeId });
    expect(await refusalOf(report(tooMuch(atTheLine)))).toMatchObject({
      fields: [{ field: 'lines.0.bulk.quantity' }],
    });
  });

  it.each([
    ['consumed.0.quantity', 'lines.0.bulk.quantity'],
    ['produced.0.itemId', 'lines.0.itemId'],
    ['lines.0.stockKeyId', 'lines.0.bulk'],
    ['lines.1.stockKeyId', 'lines.0.pieces.0'],
  ])('#1512 shows a refusal of the movement at %s as one at %s', async (field, shownField) => {
    const refusing: ProductionPorts = {
      ...wired.ports,
      reportProduction: () => Promise.reject(refusedAt(field)),
    };
    const attempt = report(reportOf([packed(await makeBulk())]), refusing);
    expect(await refusalOf(attempt)).toMatchObject({ fields: [{ field: shownField }] });
  });

  it('#1512 judges the decimals of the bulk that is moved as they were typed', async () => {
    const stockKeyId = await makeBulk();
    const strict: InventoryPorts = {
      ...inventoryPorts,
      entryDecimals: async (_tx, { unitCodes }) =>
        new Map(unitCodes.map((code) => [code, { kind: 'unit_list', decimals: 3 }])),
    };
    const wiredStrictly: ProductionPorts = {
      ...wired.ports,
      transferStock: ({ executeNested, branchId, command }) =>
        executeNested(transferCommand({ branchId, ports: strict }), command),
    };
    const bulk = { stockKeyId, quantity: kilograms('400.1234') };
    const attempt = report(reportOf([packed(stockKeyId, { bulk })]), wiredStrictly);
    expect(await refusalOf(attempt)).toMatchObject({ fields: [{ field: 'lines.0.bulk' }] });
    const typed = { stockKeyId, quantity: { value: '400500.5', unit: 'GRM' } };
    await report(reportOf([packed(stockKeyId, { bulk: typed })]), wiredStrictly);
    expect(await contentOf(wired.storeId)).toContain('MADE LOT_A 99.4995');

    const draw = (value: string) =>
      packed(stockKeyId, {
        bulk: { stockKeyId, quantity: { value, unit: 'GRM' } },
        pieces: [{ toLocationId: wired.storeId, quantity: pieces('50') }],
      });
    await report(reportOf([draw('20000.5'), draw('30000.4')]), wiredStrictly);
    expect(await contentOf(wired.storeId)).toContain('MADE LOT_A 49.4986');
  });

  it('#1512 refuses bulk after its last day', async () => {
    const stockKeyId = await makeBulk();
    const expired: ProductionPorts = {
      ...wired.ports,
      lookupStock: async (tx, ids) => {
        const found = await wired.ports.lookupStock(tx, ids);
        return new Map([...found].map(([id, stock]) => [id, { ...stock, expiresOn: YESTERDAY }]));
      },
    };
    expect(await refusalOf(report(reportOf([packed(stockKeyId)]), expired))).toMatchObject({
      code: 'stock_expired',
      fields: [{ field: 'lines.0.bulk.stockKeyId' }],
    });
  });

  it('#1512 refuses pieces that are not counted in the unit of the order', async () => {
    const stockKeyId = await makeBulk();
    const weighed = [{ toLocationId: wired.storeId, quantity: kilograms('400') }];
    expect(
      await refusalOf(report(reportOf([packed(stockKeyId, { pieces: weighed })]))),
    ).toMatchObject({ fields: [{ field: 'lines.0.pieces.0.quantity' }] });
  });

  it('#1512 refuses bulk that is not what the order makes', async () => {
    const filler = await putDown(items.filler.id, wired.placeId, { value: '500' });
    expect(await refusalOf(report(reportOf([packed(filler)])))).toMatchObject({
      code: 'order_line_stock_mismatch',
      fields: [{ field: 'lines.0.bulk.stockKeyId' }],
    });
  });

  it('#1512 refuses a material line that somebody finished', async () => {
    const stockKeyId = await makeBulk();
    const labels = await bringLabels('800');
    const orderLineId = await labelLineId();
    await dispense({ orderLineId, stockKeyId: labels, quantity: pieces('795') });
    await floor(wired.ports).finishLine(requestBy(colleague(), ['production.dispensing.save']), {
      commandId: uuidv7(),
      orderLineId,
    });
    const materials = [{ orderLineId, stockKeyId: labels, quantity: pieces('5') }];
    expect(await refusalOf(report(reportOf([packed(stockKeyId, { materials })])))).toMatchObject({
      code: 'order_line_finished',
      fields: [{ field: 'lines.0.materials.0.orderLineId' }],
    });
  });
});

describe('dispensing on an order that is packed', () => {
  beforeEach(() => setUp());

  /** The lines of the item that the order makes, and 400 kg of it at the production place. */
  async function bulkAtTheLine() {
    const stockKeyId = await putDown(items.made.id, wired.placeId, {
      value: '400',
      lot: { code: 'LOT_OLD' },
    });
    const lines = (await storedLines()).filter(({ itemId }) => itemId === items.made.id);
    const ofRecipe = lines.find(({ packedOutputNumber }) => packedOutputNumber === null);
    const ofPacked = lines.find(({ packedOutputNumber }) => packedOutputNumber !== null);
    return { stockKeyId, ofRecipe, ofPacked };
  }

  it('#1876 TC1 refuses bulk against the line of the packed item, with nothing posted', async () => {
    await releasePackedOrder(wired);
    const { stockKeyId, ofPacked } = await bulkAtTheLine();
    const body = { orderLineId: ofPacked?.id, stockKeyId, quantity: kilograms('400') };
    expect(await refusalOf(dispense(body))).toMatchObject({
      code: 'WRITE-001',
      fields: [
        { field: 'orderLineId', message: expect.stringContaining('Report the packed pieces') },
      ],
    });
    expect(await contentOf(wired.placeId)).toEqual(['MADE LOT_OLD 400']);
    expect(await storedDispensings()).toEqual([]);
  });

  it("#1876 TC2 takes the same item against a line of the order's own recipe", async () => {
    const [binder, filler] = byPercentage.lines;
    await releasePackedOrder(wired, {
      lines: [binder, { ...filler, itemId: items.made.id }],
    });
    const { stockKeyId, ofRecipe } = await bulkAtTheLine();
    const body = { orderLineId: ofRecipe?.id, stockKeyId, quantity: kilograms('400') };
    expect((await dispense(body)).data).toMatchObject({ dispensed: kilograms('400') });
  });

  it('#1876 TC3 takes another material of the packed item', async () => {
    await releasePackedOrder(wired);
    const stockKeyId = await bringLabels('800');
    const body = { orderLineId: await labelLineId(), stockKeyId, quantity: pieces('800') };
    expect((await dispense(body)).data).toMatchObject({ dispensed: pieces('800') });
  });
});

describe('which lot the pieces join', () => {
  beforeEach(async () => {
    await setUp();
    orderId = await releasePackedOrder(wired);
  });

  const receipt = { type: 'goods_receipt', id: uuidv7(), code: 'GRN-1' };

  it.each([
    ['a goods receipt', () => receivePieces(receipt), 'GRN-1 made it'],
    ['an opening balance', putPiecesDown, 'It is not known what made it'],
  ])('#1989 TC1 refuses pieces whose lot was made by %s', async (_maker, makeLot, maker) => {
    const stockKeyId = await makeBulk();
    await makeLot();
    const before = await contentOf(wired.storeId);
    expect(await refusalOf(report(reportOf([packed(stockKeyId)])))).toMatchObject({
      fields: [
        {
          field: 'lines.0.bulk.stockKeyId',
          message: expect.stringMatching(new RegExp(`Lot LOT_A .*${maker}`)),
        },
      ],
    });
    expect(await contentOf(wired.storeId)).toEqual(before);
  });

  it('#1989 TC1 refuses pieces whose lot a goods receipt made while the report was checked', async () => {
    const stockKeyId = await makeBulk();
    await receivePieces(receipt);
    let lookups = 0;
    const late: ProductionPorts = {
      ...wired.ports,
      lookupLots: async (tx, lots) => {
        lookups += 1;
        return lookups === 1 ? [] : wired.ports.lookupLots(tx, lots);
      },
    };
    expect(await refusalOf(report(reportOf([packed(stockKeyId)]), late))).toMatchObject({
      fields: [{ field: 'lines.0.bulk.stockKeyId' }],
    });
    expect(await contentOf(wired.storeId)).toEqual(['MADE LOT_A 500']);
  });

  it('#1989 TC2 adds the pieces of two orders that pack one bulk lot to one lot', async () => {
    const stockKeyId = await makeBulk();
    const some = packed(stockKeyId, {
      bulk: { stockKeyId, quantity: kilograms('200') },
      pieces: [{ toLocationId: wired.storeId, quantity: pieces('400') }],
    });
    await report(reportOf([some]));
    orderId = await releaseAnotherPackedOrder();
    await report(reportOf([some]));
    expect(await contentOf(wired.storeId)).toEqual(['MADE LOT_A 100', 'PACKED LOT_A 800']);
  });
});

describe('where the bulk may lie', () => {
  it('#1989 TC3 refuses bulk at another production place', async () => {
    await setUp();
    orderId = await releasePackedOrder(wired);
    const otherLineId = await createPlace('production', 'LINE-2');
    const stockKeyId = await makeBulk({ toLocationId: otherLineId });
    const otherLine = {
      id: otherLineId,
      code: 'LINE-2',
      branchId: branchOf(home()),
      locationType: 'production',
      active: true,
    };
    const knowing: ProductionPorts = {
      ...wired.ports,
      lookupPlaces: async () => new Map([[otherLineId, otherLine]]),
    };
    expect(await refusalOf(report(reportOf([packed(stockKeyId)]), knowing))).toMatchObject({
      fields: [{ field: 'lines.0.bulk.stockKeyId', message: expect.stringContaining('LINE-2') }],
    });
    expect(await contentOf(otherLineId)).toEqual(['MADE LOT_A 500']);
  });
});

describe('storing the materials of a packing', () => {
  let counting: CountingDatabase;

  beforeEach(async () => {
    counting = countingDatabase(database.appUrl, 1);
    await setUp();
    orderId = await releasePackedOrder(wired);
  });

  afterEach(() => counting.end());

  it('#1989 TC5 takes no statement more for a third material', async () => {
    const stockKeyId = await makeBulk({ toLocationId: wired.placeId });
    const labels = await bringLabels('800');
    const orderLineId = await labelLineId();
    const material = { orderLineId, stockKeyId: labels, quantity: pieces('10') };
    const counted = new FloorController({
      db: counting.db,
      catalogue,
      resolver: database.resolver,
      ports: wired.ports,
    });
    const statementsFor = async (materials: readonly object[]) => {
      const bulk = { stockKeyId, quantity: kilograms('50') };
      const body = reportOf([packed(stockKeyId, { bulk, materials })]);
      counting.reset();
      await counted.reportOutput(requestBy(colleague(), PACKER_KEYS), body);
      return counting.statements();
    };
    // The first report also starts the order and makes the lot of the pieces, so it is not compared.
    await statementsFor([material]);
    const forTwo = await statementsFor([material, material]);
    expect(await statementsFor([material, material, material])).toBe(forTwo);
    expect(await storedDispensings()).toHaveLength(6);
  });
});

describe('packing an item that is not tracked by lot', () => {
  it('#1512 brings its pieces in without a lot', async () => {
    wired = await wiredToQuality([]);
    await trackByLot(items.made.id);
    orderId = await releasePackedOrder(wired);
    await report(reportOf([packed(await makeBulk())]));
    expect(await contentOf(wired.storeId)).toEqual(['MADE LOT_A 99.5', 'PACKED - 800']);
  });

  it('#1512 refuses its pieces when they must be inspected, because they have no lot', async () => {
    wired = await wiredToQuality([items.packed.id]);
    await trackByLot(items.made.id);
    orderId = await releasePackedOrder(wired);
    const body = reportOf([packed(await makeBulk())]);
    expect(await refusalOf(report(body))).toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'lines.0.bulk.stockKeyId' }],
    });
    expect(await contentOf(wired.storeId)).toEqual(['MADE LOT_A 500']);
  });
});

describe('packing bulk that links its units by a value of the lot', () => {
  it('#1512 TC4 compares by the value of the lot, and gives no figure for a lot without one', async () => {
    await setUp();
    orderId = await releasePackedOrder(wired, {
      bulkLine: {
        quantity: { value: '0.4', unit: 'LTR' },
        linkAttributeKey: 'density',
        linkRule: 'multiply',
      },
    });
    const stockKeyId = await makeBulk({ toLocationId: wired.placeId });
    const { data: before } = await report(
      reportOf([
        packed(stockKeyId, {
          bulk: { stockKeyId, quantity: kilograms('51') },
          pieces: [{ toLocationId: wired.storeId, quantity: pieces('100') }],
        }),
      ]),
    );
    expect(before.packingUse).toMatchObject([
      { kind: 'not_comparable', attributeKey: 'density', consumed: kilograms('51') },
    ]);
    wired.lotValues.set('density', { value: '1.25', unit: 'B35' });
    const { data: after } = await report(
      reportOf([
        packed(stockKeyId, {
          bulk: { stockKeyId, quantity: kilograms('49.5') },
          pieces: [{ toLocationId: wired.storeId, quantity: pieces('100') }],
        }),
      ]),
    );
    expect(after.packingUse).toMatchObject([
      { kind: 'compared', expected: kilograms('100.000'), consumed: kilograms('100.5') },
    ]);
  });
});

describe('packing bulk that must be inspected', () => {
  it('#1512 TC2 refuses it while it is held, and packs it from the quality place once released', async () => {
    await setUp([items.made.id]);
    orderId = await releasePackedOrder(wired);
    const held = await makeBulk({ toLocationId: wired.qualityId });
    expect(await refusalOf(report(reportOf([packed(held)])))).toMatchObject({
      code: 'order_stock_held',
      fields: [{ field: 'lines.0.bulk.stockKeyId' }],
    });
    expect(await contentOf(wired.qualityId)).toEqual(['MADE LOT_A 500']);
    const [request] = await inspectionRequests();
    await decide(request?.id ?? '', 'release');
    const [released] = await stockAt(wired.qualityId);
    await report(reportOf([packed(released?.stockKeyId ?? '')]));
    expect(await contentOf(wired.qualityId)).toEqual(['MADE LOT_A 99.5']);
    expect(await contentOf(wired.storeId)).toEqual(['PACKED LOT_A 800']);
  });

  it('#1512 TC2 moves a drum whole and leaves the rest in it at the production place', async () => {
    await setUp([], { inDrums: true });
    orderId = await releasePackedOrder(wired);
    const stockKeyId = await makeBulk({
      handlingUnit: { code: 'DRUM-1', typeKey: 'type_drum' },
    });
    const { data: reported } = await report(
      reportOf([
        packed(stockKeyId, { bulk: { stockKeyId, quantity: kilograms('200') } }),
        packed(stockKeyId, { bulk: { stockKeyId, quantity: kilograms('100') } }),
      ]),
    );
    expect(await typesOf(reported.movementIds)).toEqual(['transfer', 'production', 'production']);
    expect(await contentOf(wired.placeId)).toEqual(['MADE LOT_A 200']);
    expect(await stockAt(wired.placeId)).toMatchObject([{ handlingUnit: { code: 'DRUM-1' } }]);
  });

  it('#1512 shows at the bulk a drum that cannot be locked', async () => {
    await setUp([], { inDrums: true });
    orderId = await releasePackedOrder(wired);
    const stockKeyId = await makeBulk({
      handlingUnit: { code: 'DRUM-1', typeKey: 'type_drum' },
    });
    const refusing: ProductionPorts = {
      ...wired.ports,
      lockStockToProduce: () => Promise.reject(refusedAt('lines.0.handlingUnitId')),
    };
    const attempt = report(reportOf([packed(stockKeyId)]), refusing);
    expect(await refusalOf(attempt)).toMatchObject({ fields: [{ field: 'lines.0.bulk' }] });
  });

  it('#1512 holds pieces that must be inspected themselves, in one request for their lot', async () => {
    await setUp([items.packed.id]);
    orderId = await releasePackedOrder(wired);
    const stockKeyId = await makeBulk();
    const inStore = reportOf([packed(stockKeyId)]);
    expect(await refusalOf(report(inStore))).toMatchObject({
      fields: [{ field: 'lines.0.pieces.0.toLocationId' }],
    });
    const atQuality = [{ toLocationId: wired.qualityId, quantity: pieces('800') }];
    const { data: reported } = await report(reportOf([packed(stockKeyId, { pieces: atQuality })]));
    expect(await stockAt(wired.qualityId)).toMatchObject([{ status: 'quality_hold' }]);
    expect(await inspectionRequests()).toMatchObject([
      {
        id: reported.inspectionRequestIds[0],
        itemId: items.packed.id,
        lotCode: 'LOT_A',
        lotValue: '800',
      },
    ]);
  });

  it('#1965 TC2 takes pieces of two packed lines at a place that held pieces have left again', async () => {
    await setUp([items.packed.id]);
    orderId = await releasePackedOrder(wired);
    const stockKeyId = await makeBulk();
    const filledAt = (toLocationId: string, count: string) =>
      packed(stockKeyId, {
        bulk: { stockKeyId, quantity: kilograms('50') },
        pieces: [{ toLocationId, quantity: pieces(count) }],
      });
    await report(reportOf([filledAt(wired.qualityId, '100')]));
    await moveStock(wired.qualityId, wired.otherQualityId);
    await moveStock(wired.otherQualityId, wired.thirdQualityId);
    const { otherQualityId } = wired;
    await report(reportOf([filledAt(otherQualityId, '100'), filledAt(otherQualityId, '60')]));
    expect(await inspectionRequests()).toMatchObject([{ lotValue: '100' }, { lotValue: '160' }]);
  });
});
