import { eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { holdMaterialRequest, readMovements } from '@loomtiq/inventory';
import { auditEntryProbe } from '@loomtiq/testing';
import { deriveCommandId } from '@loomtiq/write';
import { totalWith } from '../../domain';
import { lockOrder, orderOutputsOf, requestIdOfOrder } from '../../infra/order-repository';
import { productionOrder } from '../../infra/order-schema';
import type { ProductionPorts } from '../../index';
import { floor, kilograms } from './floor-command-fixture';
import {
  createPlace,
  inventoryReader,
  readMovementsOf,
  TODAY,
  wiredToInventory,
} from './inventory-fixture';
import { reachTheLock, signal } from './lock-fixture';
import {
  planner,
  publish,
  saveDraft,
  storedEvents,
  storedOrders,
  type Wired,
} from './order-command-fixture';
import { asPlanner, branchOf } from './order-fixture';
import {
  author,
  byPercentage,
  colleague,
  items,
  orders,
  otherBranch,
  refusalOf,
  requestBy,
  variants,
} from './recipe-command-fixture';
import { database, home, otherTenant } from './recipe-fixture';
import { expectLotDate, putDown, receive, stockAt, trackByLot } from './stock-fixture';

const REPORTER_KEYS = ['production.output.save', 'inventory.production.save'];
const YESTERDAY = '2027-01-09';
const TOMORROW = '2027-01-11';

let wired: Wired;
let storeId: string;
let orderId: string;
let recipeVersionId: string;

const made = (change: object = {}) => ({
  kind: 'made',
  itemId: items.made.id,
  quantity: kilograms('500'),
  toLocationId: storeId,
  lotCode: 'LOT_A',
  ...change,
});

const coProduct = () => made({ itemId: items.binder.id, quantity: kilograms('12'), lotCode: null });

const byProduct = () => made({ itemId: items.filler.id, quantity: kilograms('3'), lotCode: null });

const reportOf = (lines: readonly object[], change: object = {}) => ({
  commandId: uuidv7(),
  businessDate: TODAY,
  orderId,
  lines,
  ...change,
});

const report = (body: object, ports: ProductionPorts = wired.ports) =>
  floor(ports).reportOutput(requestBy(colleague(), REPORTER_KEYS), body);

const setStatus = (status: string) => asPlanner((tx) => tx.update(productionOrder).set({ status }));

/** What lies in the store: the item, the lot and the quantity. */
const inStore = async () =>
  (await stockAt(storeId))
    .map(({ item, lot, onHand }) => `${item.code} ${lot?.code ?? '-'} ${onHand.value}`)
    .sort();

const expectLotMadeOn = (date: string) =>
  expectLotDate({ itemId: items.made.id, code: 'LOT_A' }, date);

/** Nothing came in, and the order did not start. */
async function expectNothingPosted() {
  expect(await inStore()).toEqual([]);
  expect(await storedOrders()).toMatchObject([{ status: 'released', version: 2 }]);
}

/** A released order of 1,000 kilograms. Gives its id. */
async function releaseOrder(): Promise<string> {
  const draft = await saveDraft(wired, { recipeVersionId });
  const { data: released } = await orders(wired.ports).release(planner(), draft);
  return released.orderId;
}

beforeEach(async () => {
  await database.reset();
  wired = await wiredToInventory();
  storeId = await createPlace('storage', 'STORE-1');
  await trackByLot(items.made.id);
  ({ recipeVersionId } = await publish({
    outputs: [
      ...byPercentage.outputs,
      { role: 'co_product', itemId: items.binder.id, expected: { kind: 'share', percent: '0.5' } },
      { role: 'by_product', itemId: items.filler.id, expected: { kind: 'share', percent: '0.5' } },
    ],
  }));
  orderId = await releaseOrder();
});

describe('reporting the output of an order', () => {
  it('#1509 TC1 posts it into its lot, made on the business date of the report', async () => {
    const body = reportOf([made()]);
    const { data: reported } = await report(body);
    expect(reported).toEqual({
      commandId: body.commandId,
      orderId,
      status: 'in_progress',
      movementIds: [expect.any(String)],
      inspectionRequestIds: [],
      packingUse: [],
    });
    expect(await inStore()).toEqual(['MADE LOT_A 500']);
    const { rows } = await readMovements(inventoryReader(), {});
    expect(rows).toMatchObject([
      {
        movementId: reported.movementIds[0],
        movementType: 'production',
        sourceDocument: { type: 'production_order', id: orderId, code: 'PO-00001' },
      },
    ]);
    await expectLotMadeOn(TODAY);
  });

  it('#1509 TC1 dates the lot once when several lines of the report go into it', async () => {
    const otherStoreId = await createPlace('storage', 'STORE-2');
    await report(reportOf([made(), made({ toLocationId: otherStoreId }), made()]));
    expect(await inStore()).toEqual(['MADE LOT_A 1000']);
    expect(await stockAt(otherStoreId)).toMatchObject([{ onHand: { value: '500' } }]);
    await expectLotMadeOn(TODAY);
  });

  it('#1509 TC2 leaves the date of a lot as it is when a later report adds to it', async () => {
    await report(reportOf([made()], { businessDate: YESTERDAY }));
    await report(reportOf([made({ quantity: kilograms('20') })]));
    expect(await inStore()).toEqual(['MADE LOT_A 520']);
    await expectLotMadeOn(YESTERDAY);
  });

  it('#1865 TC1 refuses a report dated after today at the branch', async () => {
    const body = reportOf([made()], { businessDate: TOMORROW });
    expect(await refusalOf(report(body))).toMatchObject({
      fields: [{ field: 'businessDate', message: expect.stringContaining(TODAY) }],
    });
    await expectNothingPosted();
  });

  it('#1865 TC2 takes a report of today and one of an earlier day', async () => {
    await report(reportOf([made()], { businessDate: YESTERDAY }));
    await report(reportOf([made({ lotCode: 'LOT_B' })]));
    expect(await inStore()).toEqual(['MADE LOT_A 500', 'MADE LOT_B 500']);
  });

  it('#1509 refuses a made line onto a lot that another order made', async () => {
    const other = await releaseOrder();
    await report(reportOf([made()], { orderId: other }));
    const ofBoth = reportOf([made({ lotCode: 'LOT_B' }), made()]);
    const refusal = await refusalOf(report(ofBoth));
    expect(refusal).toMatchObject({ code: 'WRITE-001', fields: [{ field: 'lines.1.lotCode' }] });
    expect(refusal.fields?.[0]?.message).toContain('LOT_A');
    expect(refusal.fields?.[0]?.message).toContain('PO-00002');
    expect(await inStore()).toEqual(['MADE LOT_A 500']);
  });

  it('#1509 refuses a made line onto a lot that was received', async () => {
    const sourceDocument = { type: 'purchase_order', id: uuidv7(), code: 'ORDER-9' };
    await receive(items.made.id, '5', { lot: { code: 'LOT_A' }, sourceDocument });
    const refusal = await refusalOf(report(reportOf([made()])));
    expect(refusal).toMatchObject({ code: 'WRITE-001', fields: [{ field: 'lines.0.lotCode' }] });
    expect(refusal.fields?.[0]?.message).toContain('LOT_A');
    expect(refusal.fields?.[0]?.message).toContain('ORDER-9');
    await expectNothingPosted();
  });

  it('#1509 refuses a made line onto a lot whose origin is not known', async () => {
    const otherPlaceId = await createPlace('storage', 'OPENING-1');
    await putDown(items.made.id, otherPlaceId, { value: '5', lot: { code: 'LOT_A' } });
    expect(await refusalOf(report(reportOf([made()])))).toMatchObject({
      fields: [
        { field: 'lines.0.lotCode', message: expect.stringContaining('not known what made it') },
      ],
    });
    await expectNothingPosted();
  });

  it('#1509 refuses a new lot that another order makes while the report is under way', async () => {
    const other = await releaseOrder();
    let isFirstLook = true;
    const overtaken: ProductionPorts = {
      ...wired.ports,
      lookupLots: async (tx, lots) => {
        const found = await wired.ports.lookupLots(tx, lots);
        if (isFirstLook) {
          isFirstLook = false;
          await report(reportOf([made()], { orderId: other }));
        }
        return found;
      },
    };
    expect(await refusalOf(report(reportOf([made()]), overtaken))).toMatchObject({
      fields: [{ field: 'lines.0.lotCode' }],
    });
    expect(await inStore()).toEqual(['MADE LOT_A 500']);
  });

  it('#1509 TC3 posts a co-product and a by-product as more lines of one movement', async () => {
    const { data: reported } = await report(reportOf([made(), coProduct(), byProduct()]));
    expect(reported.movementIds).toHaveLength(1);
    expect(await inStore()).toEqual(['BINDER - 12', 'FILLER - 3', 'MADE LOT_A 500']);
  });

  it('#1509 TC4 adds up to all parts when inventory is read by the order', async () => {
    await report(reportOf([made({ quantity: kilograms('300.5') })]));
    await report(reportOf([made({ quantity: kilograms('200'), lotCode: 'LOT_B' }), coProduct()]));
    const document = { type: 'production_order', id: orderId };
    const movements = await asPlanner((tx) => readMovementsOf(tx, document));
    const produced = movements
      .flatMap(({ lines }) => lines)
      .filter(({ itemId, effect }) => itemId === items.made.id && effect === 'produced');
    const total = produced
      .map(({ quantity }) => quantity)
      .reduce((sum, quantity) => totalWith(sum, quantity), kilograms('0'));
    expect(total).toEqual(kilograms('500.5'));
  });

  it('#1509 TC5 starts a released order, once', async () => {
    const { data: first } = await report(reportOf([made()]));
    await report(reportOf([made()]));
    expect(await storedOrders()).toMatchObject([{ status: 'in_progress', version: 3 }]);
    expect((await storedEvents()).slice(2)).toMatchObject([
      { toStatus: 'in_progress', reason: 'first_output', movementId: first.movementIds[0] },
    ]);
  });

  it.each(['completed', 'closed', 'cancelled'])(
    '#1509 TC5 refuses output for an order that is %s',
    async (status) => {
      await setStatus(status);
      expect(await refusalOf(report(reportOf([made()])))).toMatchObject({
        code: 'order_step_not_allowed',
        fields: [{ field: 'orderId', message: expect.stringContaining(`output on ${status}`) }],
      });
      expect(await inStore()).toEqual([]);
    },
  );

  it('#1509 TC6 posts once when the same report is sent again', async () => {
    const body = reportOf([made()]);
    const sent: string[] = [];
    const listening: ProductionPorts = {
      ...wired.ports,
      reportProduction: (call) => {
        sent.push(call.command.commandId);
        return wired.ports.reportProduction(call);
      },
    };
    const first = await report(body, listening);
    expect(await report(body, listening)).toEqual(first);
    expect(sent).toEqual([deriveCommandId(body.commandId, 'report_made')]);
    expect(await inStore()).toEqual(['MADE LOT_A 500']);
  });

  it('#1509 holds the request before the order, as a store does that issues against it', async () => {
    const branchId = branchOf(home());
    const requestId = await asPlanner((tx) => requestIdOfOrder(tx, { orderId, branchId }));
    const requestHeld = signal();
    const storeIssue = asPlanner(async (tx) => {
      await holdMaterialRequest(tx, { materialRequestId: requestId ?? '', branchId });
      requestHeld.give();
      await reachTheLock();
      // Ends in a deadlock when the report holds the order while it waits for the request.
      await lockOrder(tx, { orderId, branchId });
    });
    await requestHeld.given;
    await Promise.all([storeIssue, report(reportOf([made()]))]);
    expect(await inStore()).toEqual(['MADE LOT_A 500']);
  });

  it('#1509 TC6 keeps nothing when the report fails after the posting', async () => {
    const failing: ProductionPorts = {
      ...wired.ports,
      reportProduction: async (call) => {
        await wired.ports.reportProduction(call);
        throw new Error('the connection was lost');
      },
    };
    await expect(report(reportOf([made()]), failing)).rejects.toThrow('the connection was lost');
    await expectNothingPosted();
  });

  it.each(REPORTER_KEYS)('#1509 TC7 needs the right %s', async (missing) => {
    const granted = REPORTER_KEYS.filter((key) => key !== missing);
    const attempt = floor(wired.ports).reportOutput(
      requestBy(colleague(), granted),
      reportOf([made()]),
    );
    await expect(attempt).rejects.toThrow(missing);
    await expectNothingPosted();
  });

  it.each([
    ['another tenant', () => [otherTenant().users.corporate, branchOf(otherTenant())] as const],
    ['another branch', () => [author(), otherBranch()] as const],
  ])('#1509 TC7 does not find the order from %s', async (_case, caller) => {
    const [user, branchId] = caller();
    const attempt = floor(wired.ports).reportOutput(
      requestBy(user, REPORTER_KEYS, branchId),
      reportOf([made()]),
    );
    expect(await refusalOf(attempt)).toMatchObject({ code: 'order_not_found' });
    await expectNothingPosted();
  });

  it.each([
    ['an item the order does not make', () => ({ itemId: items.packed.id })],
    ['a variant the order does not make', () => ({ variantId: variants.ofBinder.id })],
  ])('#1509 refuses %s, with nothing posted', async (_case, change) => {
    const body = reportOf([made(), made(change())]);
    expect(await refusalOf(report(body))).toMatchObject({
      code: 'order_output_mismatch',
      fields: [{ field: 'lines.1.itemId' }],
    });
    await expectNothingPosted();
  });

  it('#1512 names the wrong variant of a made line before the lot that another document made', async () => {
    const sourceDocument = { type: 'purchase_order', id: uuidv7(), code: 'ORDER-9' };
    await receive(items.made.id, '5', { lot: { code: 'LOT_A' }, sourceDocument });
    const wrong = made({ variantId: variants.ofBinder.id });
    expect(await refusalOf(report(reportOf([wrong])))).toMatchObject({
      code: 'order_output_mismatch',
      fields: [{ field: 'lines.0.itemId' }],
    });
    await expectNothingPosted();
  });

  it('#1512 refuses pieces of an item that the order does not pack', async () => {
    const notPacked = {
      kind: 'packed',
      itemId: items.packed.id,
      bulk: { stockKeyId: uuidv7(), quantity: kilograms('4') },
      materials: [],
      pieces: [{ toLocationId: storeId, quantity: { value: '4', unit: 'H87' } }],
    };
    expect(await refusalOf(report(reportOf([notPacked])))).toMatchObject({
      code: 'order_output_mismatch',
      fields: [{ field: 'lines.0.itemId' }],
    });
    await expectNothingPosted();
  });

  it('#1509 passes on the refusal of inventory when a lot has no code', async () => {
    expect(await refusalOf(report(reportOf([made({ lotCode: null })])))).toMatchObject({
      fields: [{ field: 'lines.0.lotCode' }],
    });
    await expectNothingPosted();
  });

  it('#1509 brings output into the handling unit it names', async () => {
    await trackByLot(items.made.id, { inDrums: true });
    const handlingUnit = { code: 'DRUM-1', typeKey: 'type_drum' };
    await report(reportOf([made({ handlingUnit })]));
    expect(await stockAt(storeId)).toMatchObject([{ handlingUnit: { code: 'DRUM-1' } }]);
  });

  it('#1509 takes ids in capitals too', async () => {
    const capitals = { itemId: items.made.id.toUpperCase() };
    await report(reportOf([made(capitals)], { orderId: orderId.toUpperCase() }));
    expect(await inStore()).toEqual(['MADE LOT_A 500']);
  });

  it('#1509 audits what each output brought in', async () => {
    const { data: reported } = await report(reportOf([made(), coProduct()]));
    const outputs = await asPlanner((tx) => orderOutputsOf(tx, orderId));
    const idOf = (itemId: string) => outputs.find((output) => output.itemId === itemId)?.id;
    const rows = await asPlanner((tx) =>
      tx
        .select()
        .from(auditEntryProbe)
        .where(eq(auditEntryProbe.entity, 'production_order_output')),
    );
    const auditOf = (outputId: string | undefined) =>
      Object.fromEntries(
        rows
          .filter(({ entityId, fieldName }) => entityId === outputId && /^report/.test(fieldName))
          .map(({ fieldName, afterValue }) => [fieldName, afterValue]),
      );
    const posted = { reported_unit: 'KGM', report_movement_id: reported.movementIds[0] };
    expect(auditOf(idOf(items.made.id))).toEqual({
      ...posted,
      reported_value: '500',
      reported_lot_code: 'LOT_A',
    });
    expect(auditOf(idOf(items.binder.id))).toMatchObject({ ...posted, reported_value: '12' });
  });
});
