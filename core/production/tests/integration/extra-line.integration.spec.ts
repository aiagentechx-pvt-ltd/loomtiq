import { eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { auditEntryProbe } from '@loomtiq/testing';
import { productionOrder } from '../../infra/order-schema';
import type { ProductionPorts } from '../../index';
import {
  finishLines,
  floor,
  kilograms,
  operator,
  OPERATOR_KEYS,
  releaseWithStockAtTheLine,
  storedDispensings,
  storedLines,
} from './floor-command-fixture';
import { storedRequests, wiredToInventory } from './inventory-fixture';
import { saveDraft, storedEvents, storedOrders, type Wired } from './order-command-fixture';
import { asPlanner, branchOf } from './order-fixture';
import { releasePackedOrder } from './packed-order-fixture';
import {
  author,
  items,
  otherBranch,
  refusalOf,
  requestBy,
  variants,
} from './recipe-command-fixture';
import { database, otherTenant } from './recipe-fixture';
import { putDown } from './stock-fixture';

let wired: Wired;
let atTheLine: Awaited<ReturnType<typeof releaseWithStockAtTheLine>>;

const extraLine = (change: object = {}) => ({
  commandId: uuidv7(),
  orderId: atTheLine.orderId,
  itemId: items.additive.id,
  quantity: kilograms('25'),
  reasonCode: 'reason_a',
  ...change,
});

const add = (change: object = {}, ports: ProductionPorts = wired.ports) =>
  floor(ports).addExtraLine(operator(), extraLine(change));

const dispense = (orderLineId: string, value: string, stockKeyId = atTheLine.stockKeyId) =>
  floor(wired.ports).dispense(operator(), atTheLine.take(value, { orderLineId, stockKeyId }));

const BINDER_IN_A_VARIANT = { itemId: items.binder.id, variantId: variants.ofBinder.id };

const setStatus = (status: string) => asPlanner((tx) => tx.update(productionOrder).set({ status }));

const expectNoExtraLine = async () => expect(await storedLines()).toHaveLength(2);

beforeEach(async () => {
  await database.reset();
  wired = await wiredToInventory();
});

describe('adding a line beyond the recipe', () => {
  beforeEach(async () => {
    atTheLine = await releaseWithStockAtTheLine(wired);
  });

  it('#1508 TC4 stores it as extra with its reason, after the lines of the recipe', async () => {
    const { data: added } = await add({
      ...BINDER_IN_A_VARIANT,
      quantity: { value: '25000.6', unit: 'GRM' },
    });
    expect(added).toEqual({
      commandId: expect.any(String),
      orderId: atTheLine.orderId,
      orderLineId: expect.any(String),
    });
    expect((await storedLines())[2]).toMatchObject({
      id: added.orderLineId,
      lineNumber: 3,
      isExtra: true,
      extraReasonCode: 'reason_a',
      ...BINDER_IN_A_VARIANT,
      packedOutputNumber: null,
      stage: null,
      exactValue: '25000.60000000000000',
      exactUnit: 'GRM',
      roundedValue: '25.001000',
      baseUnit: 'KGM',
      underPercent: '100.000000',
      overPercent: '0.000000',
    });
  });

  it('#1508 TC4 raises no request, and leaves the order as it was', async () => {
    const before = [await storedRequests(), await storedOrders(), await storedEvents()];
    await add();
    expect([await storedRequests(), await storedOrders(), await storedEvents()]).toEqual(before);
  });

  it('#1508 audits the line with its reason', async () => {
    const { data: added } = await add();
    const audits = await asPlanner((tx) =>
      tx.select().from(auditEntryProbe).where(eq(auditEntryProbe.entityId, added.orderLineId)),
    );
    expect(audits).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ fieldName: 'is_extra', afterValue: true }),
        expect.objectContaining({ fieldName: 'extra_reason_code', afterValue: 'reason_a' }),
      ]),
    );
  });

  it('#1508 TC2 posts nothing, and is dispensed like any other line up to its quantity', async () => {
    const stockKeyId = await putDown(items.additive.id, wired.placeId, { value: '50' });
    const { data: added } = await add();
    expect(await storedDispensings()).toEqual([]);
    await dispense(added.orderLineId, '24', stockKeyId);
    expect(await refusalOf(dispense(added.orderLineId, '1.001', stockKeyId))).toMatchObject({
      code: 'order_line_above_limit',
    });
    await dispense(added.orderLineId, '1', stockKeyId);
  });

  it('#1508 TC2 is added to an order in progress too', async () => {
    await dispense(atTheLine.binderLine.id, '10');
    expect(await storedOrders()).toMatchObject([{ status: 'in_progress' }]);
    await add();
    expect(await storedLines()).toHaveLength(3);
  });

  it('#1508 is finished with nothing dispensed', async () => {
    const { data: added } = await add();
    await floor(wired.ports).finishLine(operator(), {
      commandId: uuidv7(),
      orderLineId: added.orderLineId,
    });
    expect((await storedLines())[2]?.finishedAt).toBeInstanceOf(Date);
  });

  it('#1508 numbers two that are added at once one after the other', async () => {
    await Promise.all([add(), add()]);
    expect((await storedLines()).map(({ lineNumber }) => lineNumber)).toEqual([1, 2, 3, 4]);
  });

  it('#1508 adds one line when it is sent again', async () => {
    const body = extraLine();
    const first = await add(body);
    expect(await add(body)).toEqual(first);
    expect(await storedLines()).toHaveLength(3);
  });

  it.each([
    ['is not in the list', {}, { reasonCode: 'reason_x' }],
    ['has no list, because no pack gives one', { extraReasons: () => [] }, {}],
  ])('#1508 TC3 refuses a reason that %s', async (_case, ports, change) => {
    expect(await refusalOf(add(change, { ...wired.ports, ...ports }))).toMatchObject({
      code: 'order_extra_reason_unknown',
      fields: [{ field: 'reasonCode' }],
    });
    await expectNoExtraLine();
  });

  it.each(['completed', 'closed', 'cancelled'])(
    '#1508 TC5 is refused for an order that is %s',
    async (status) => {
      await setStatus(status);
      expect(await refusalOf(add())).toMatchObject({
        code: 'order_step_not_allowed',
        fields: [{ field: 'orderId' }],
      });
      await expectNoExtraLine();
    },
  );

  it('#1508 is refused for a draft', async () => {
    const recipeVersionId = (await storedOrders())[0]?.recipeVersionId ?? '';
    const { orderId } = await saveDraft(wired, { recipeVersionId });
    expect(await refusalOf(add({ orderId }))).toMatchObject({ code: 'order_step_not_allowed' });
  });

  it('#2140 TC5 refuses the item of a recipe line, and names that line', async () => {
    expect(await refusalOf(add({ itemId: items.filler.id }))).toMatchObject({
      code: 'WRITE-001',
      fields: [
        { field: 'itemId', message: expect.stringMatching(/^Line 2 .*upper limit.*deviation/) },
      ],
    });
    await expectNoExtraLine();
  });

  it('#2140 TC5 says that the line takes nothing more once it is finished', async () => {
    await finishLines(wired, atTheLine.orderId);
    expect(await refusalOf(add({ itemId: items.filler.id }))).toMatchObject({
      fields: [{ field: 'itemId', message: expect.stringMatching(/^Line 2 .*is finished/) }],
    });
  });

  it.each([
    ['an item that no recipe line has', {}],
    ['another variant of the item of a recipe line', BINDER_IN_A_VARIANT],
  ])('#2140 TC6 adds %s, also twice', async (_case, change) => {
    await add(change);
    await add(change);
    expect((await storedLines()).map(({ isExtra }) => isExtra)).toEqual([false, false, true, true]);
  });

  it.each([
    ['an inactive item', { itemId: items.retired.id }],
    ['a variant of another item', { variantId: variants.ofMade.id }],
  ])('#1508 refuses %s', async (_case, change) => {
    expect(await refusalOf(add(change))).toMatchObject({
      code: 'order_item_inactive',
      fields: [{ field: 'itemId' }],
    });
    await expectNoExtraLine();
  });

  it.each([
    ['does not convert', { value: '25', unit: 'LTR' }, 'quantity.unit'],
    ['comes to nothing', { value: '0.4', unit: 'GRM' }, 'quantity.value'],
    ['is too large to keep', { value: '99999999999999', unit: 'TNE' }, 'quantity.value'],
  ])('#1508 refuses a quantity that %s', async (_case, quantity, field) => {
    expect(await refusalOf(add({ quantity }))).toMatchObject({
      code: 'WRITE-001',
      fields: [{ field }],
    });
    await expectNoExtraLine();
  });

  it('#1508 TC6 needs the right to dispense', async () => {
    const reader = requestBy(author(), ['production.order.view']);
    const attempt = floor(wired.ports).addExtraLine(reader, extraLine());
    await expect(attempt).rejects.toThrow('production.dispensing.save');
  });

  it.each([
    ['another tenant', () => [otherTenant().users.corporate, branchOf(otherTenant())] as const],
    ['another branch', () => [author(), otherBranch()] as const],
  ])('#1508 does not find the order from %s', async (_case, caller) => {
    const [user, branchId] = caller();
    const attempt = floor(wired.ports).addExtraLine(
      requestBy(user, OPERATOR_KEYS, branchId),
      extraLine(),
    );
    expect(await refusalOf(attempt)).toMatchObject({ code: 'order_not_found' });
    await expectNoExtraLine();
  });
});

describe('adding a line to an order that is packed', () => {
  it('#2140 TC6 adds what the order makes, also when a packed item takes it as bulk', async () => {
    const orderId = await releasePackedOrder(wired);
    await floor(wired.ports).addExtraLine(operator(), {
      commandId: uuidv7(),
      orderId,
      itemId: items.made.id,
      quantity: kilograms('20'),
      reasonCode: 'reason_a',
    });
    expect((await storedLines()).at(-1)).toMatchObject({ itemId: items.made.id, isExtra: true });
  });
});
