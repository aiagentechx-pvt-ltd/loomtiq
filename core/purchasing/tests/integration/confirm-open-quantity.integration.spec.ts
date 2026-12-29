import { purchasingCommandErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { readGoodsReceipt } from '../../application/read-goods-receipt';
import { lockOrderLines } from '../../infra/purchase-order-repository';
import { auditedValues, createSeries, home, readAs } from './command-fixture';
import { linkSecondDraft, storedReceipt } from './receiving-fixture';
import { FakeInventory } from './fake-inventory';
import {
  approver,
  confirmAsClerk,
  confirmCount,
  declareDelivery,
  declareMore,
  postedQuantities,
  withoutApprove,
  readerAtDesk,
  saveCount,
  type CountedLine,
} from './parts-desk';

const approvalRequired = {
  fields: [
    {
      field: 'lines.0',
      message: expect.stringContaining(purchasingCommandErrors.approvalRequired.message),
    },
  ],
};

type CountOfLine = Omit<CountedLine, 'orderLineId'>;

/** Two drafts without an expected receipt, each counting one order line that is open for 86. */
async function twoDrafts(
  first: CountOfLine,
  second: CountOfLine = first,
): Promise<[string, string]> {
  const { orderLineIds } = await declareDelivery(['86']);
  const orderLineId = orderLineIds[0] ?? '';
  return [
    await saveCount(null, [{ orderLineId, ...first }]),
    await saveCount(null, [{ orderLineId, ...second }]),
  ];
}

/** Two drafts that each count all 86. The one confirmed second needs all of it on record as excess. */
const wholeTwice = () => twoDrafts({ counted: '86' }, { counted: '86', excess: '86' });

/** Long enough for a confirm that nothing holds up. */
const WAIT_MS = 2_000;

/** True when the attempt has neither finished nor failed after `waitMs`. */
function stillPending(attempt: Promise<unknown>, waitMs: number): Promise<boolean> {
  const settled = attempt.then(
    () => false,
    () => false,
  );
  return Promise.race([
    settled,
    new Promise<boolean>((resolve) => {
      setTimeout(() => resolve(true), waitMs);
    }),
  ]);
}

describe('two drafts of one order line', () => {
  let inventory: FakeInventory;

  beforeEach(async () => {
    await createSeries(home());
    inventory = new FakeInventory();
  });

  const read = (goodsReceiptId: string) => readGoodsReceipt(readerAtDesk(), goodsReceiptId);

  it('#2301 TC1 #2308 TC2 needs a second person once the first draft took all that was open', async () => {
    const [first, second] = await wholeTwice();
    await confirmAsClerk(inventory, first);

    await expect(confirmAsClerk(inventory, second)).rejects.toMatchObject(approvalRequired);
    expect(postedQuantities(inventory)).toEqual(['86']);
    await confirmCount(second, { user: approver(), inventory });
    expect(postedQuantities(inventory)).toEqual(['86', '86']);
  });

  it('#2301 TC3 reads a draft against what is open now', async () => {
    const [first, second] = await wholeTwice();
    expect((await read(second)).needsApproval).toBe(false);
    await confirmAsClerk(inventory, first);

    expect(await read(second)).toMatchObject({
      needsApproval: true,
      lines: [{ toleranceCheck: { openQuantity: { value: '0' }, result: 'over' } }],
    });
  });

  it('#2301 says who confirmed on the line whose open quantity the confirm changed', async () => {
    const [first, second] = await wholeTwice();
    await confirmAsClerk(inventory, first);
    await confirmCount(second, { user: approver(), inventory });

    const { lines } = await storedReceipt(second);
    expect(lines).toMatchObject([{ updatedBy: approver().id, createdBy: home().user.id }]);
  });

  it('#2301 TC2 #2326 TC5 confirms one and refuses the other when both wait for the order line', async () => {
    const { orderLineIds } = await declareDelivery(['86']);
    const line = { orderLineId: orderLineIds[0] ?? '', counted: '86' };
    const drafts = [await saveCount(null, [line]), await saveCount(null, [line])];

    // In an object, so that the transaction ends without waiting for the confirms it holds up.
    const { confirms } = await readAs(home().user, async (tx) => {
      await lockOrderLines(tx, orderLineIds);
      const started = drafts.map((id) => confirmAsClerk(inventory, id));
      const pending = started.map((confirm) => stillPending(confirm, WAIT_MS));
      expect(await Promise.all(pending)).toEqual([true, true]);
      return { confirms: started };
    });
    const outcomes = await Promise.allSettled(confirms);

    expect(outcomes.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
    expect(outcomes.find(({ status }) => status === 'rejected')).toMatchObject({
      reason: { fields: [{ message: expect.stringContaining('needs a discrepancy') }] },
    });
    expect(postedQuantities(inventory)).toEqual(['86']);
  });

  it('#2301 TC4 reads a confirmed goods receipt as its own confirm judged it', async () => {
    const [first, second] = await wholeTwice();
    await confirmAsClerk(inventory, first);
    await confirmCount(second, { user: approver(), inventory });

    expect(await read(first)).toMatchObject({
      needsApproval: false,
      lines: [{ toleranceCheck: { openQuantity: { value: '86' }, result: 'within' } }],
    });
    expect(await read(second)).toMatchObject({
      needsApproval: true,
      lines: [{ toleranceCheck: { openQuantity: { value: '0' }, result: 'over' } }],
    });
  });

  it('#2348 TC1 #2355 TC5 refuses to claim the half that came on the other goods receipt', async () => {
    const [first, claiming] = await twoDrafts({
      counted: '43',
      shorts: [{ quantity: '43', disposition: 'claim' }],
    });
    await confirmCount(first, { user: approver(), inventory });

    await expect(confirmCount(claiming, { user: approver(), inventory })).rejects.toMatchObject({
      fields: [
        {
          field: 'lines.0.discrepancies',
          message: expect.stringMatching(
            /than is missing now: 43 EA claimed, at most 0 EA possible.*then claim only what is still missing/,
          ),
        },
      ],
    });
    expect(postedQuantities(inventory)).toEqual(['43']);
  });

  it('#2301 TC6 answers a confirm that is sent again with the stored result', async () => {
    const [first] = await wholeTwice();
    const sent = { granted: withoutApprove, commandId: uuidv7(), inventory };

    const confirmed = await confirmCount(first, sent);
    const again = await confirmCount(first, sent);

    expect(again.data).toEqual(confirmed.data);
    expect(postedQuantities(inventory)).toEqual(['86']);
  });

  it('#2308 TC1 refuses a second draft that says nothing about what is too much now', async () => {
    const [first, second] = await twoDrafts({ counted: '86' });
    await confirmAsClerk(inventory, first);

    await expect(confirmCount(second, { user: approver(), inventory })).rejects.toMatchObject({
      fields: [{ field: 'lines.0.discrepancies' }],
    });
    expect(postedQuantities(inventory)).toEqual(['86']);
  });

  it('#2308 TC3 reads a draft with what is expected now', async () => {
    const [first, second] = await twoDrafts({ counted: '86' });
    await confirmAsClerk(inventory, first);

    expect(await read(second)).toMatchObject({ lines: [{ expectedQuantity: { value: '0' } }] });
  });

  it('#2308 TC5 keeps and audits what each confirm compared with', async () => {
    const [first, second] = await wholeTwice();
    await confirmAsClerk(inventory, first);
    await confirmCount(second, { user: approver(), inventory });

    expect(await read(first)).toMatchObject({ lines: [{ expectedQuantity: { value: '86' } }] });
    const confirmed = await read(second);
    expect(confirmed).toMatchObject({ lines: [{ expectedQuantity: { value: '0' } }] });
    const lineId = confirmed.lines[0]?.lineId ?? '';
    expect(await auditedValues(home().user, lineId, 'expected_value')).toEqual(['0']);
    expect(await auditedValues(home().user, lineId, 'open_value')).toEqual(['0']);
  });

  it('#2308 TC4 needs no discrepancy for the half that is still open', async () => {
    const { orderLineIds } = await declareDelivery(['86']);
    const half = { orderLineId: orderLineIds[0] ?? '', counted: '43' };
    const shortHalf = { ...half, shorts: [{ quantity: '43', disposition: 'claim' as const }] };
    const first = await saveCount(null, [shortHalf]);
    const second = await saveCount(null, [half]);
    await confirmCount(first, { user: approver(), inventory });

    expect((await confirmAsClerk(inventory, second)).data.status).toBe('confirmed');
  });

  it('#2340 TC2 needs no discrepancy for two lots that count all that another draft left open', async () => {
    const { orderLineIds } = await declareDelivery(['86']);
    const orderLineId = orderLineIds[0] ?? '';
    const lot = { orderLineId, counted: '40' };
    const twoLots = await saveCount(null, [lot, lot]);
    const rest = await saveCount(null, [
      { orderLineId, counted: '6', shorts: [{ quantity: '80', disposition: 'claim' }] },
    ]);
    await confirmCount(rest, { user: approver(), inventory });

    expect((await confirmAsClerk(inventory, twoLots)).data.status).toBe('confirmed');
    expect(postedQuantities(inventory)).toEqual(['6', '40', '40']);
  });

  it('#2308 TC6 compares with what the expected receipt still expects now', async () => {
    const { expectedReceiptId, orderLineIds } = await declareDelivery(['86'], ['100']);
    const orderLineId = orderLineIds[0] ?? '';
    const rest = await saveCount(null, [{ orderLineId, counted: '6' }]);
    const keptOpen = { quantity: '6', disposition: 'keep_open' as const };
    const first = await saveCount(expectedReceiptId, [
      { orderLineId, counted: '80', shorts: [keptOpen] },
    ]);
    await confirmAsClerk(inventory, first);
    await linkSecondDraft(rest, expectedReceiptId);

    expect(await read(rest)).toMatchObject({
      needsApproval: false,
      lines: [{ expectedQuantity: { value: '6' } }],
    });
    expect((await confirmAsClerk(inventory, rest)).data.status).toBe('confirmed');
  });

  it('#2308 TC7 takes no old shortage as the reason for what is too much now', async () => {
    const { orderLineIds } = await declareDelivery(['86']);
    const orderLineId = orderLineIds[0] ?? '';
    const first = await saveCount(null, [{ orderLineId, counted: '86' }]);
    const second = await saveCount(null, [
      { orderLineId, counted: '80', shorts: [{ quantity: '6', disposition: 'claim' }] },
    ]);
    await confirmAsClerk(inventory, first);

    await expect(confirmCount(second, { user: approver(), inventory })).rejects.toMatchObject({
      fields: [
        {
          field: 'lines.0.discrepancies',
          message: expect.stringContaining('Record an excess discrepancy'),
        },
      ],
    });
  });

  it('#2308 TC8 needs the excess on record when a delivery finds nothing open on the order line', async () => {
    const { expectedReceiptId, orderLineIds } = await declareDelivery(['86'], ['100']);
    const orderLineId = orderLineIds[0] ?? '';
    const delivered = await saveCount(expectedReceiptId, [{ orderLineId, counted: '86' }]);
    await confirmAsClerk(inventory, await saveCount(null, [{ orderLineId, counted: '100' }]));

    await expect(confirmCount(delivered, { user: approver(), inventory })).rejects.toMatchObject({
      fields: [{ field: 'lines.0.discrepancies' }],
    });
    expect(postedQuantities(inventory)).toEqual(['100']);
  });

  it('#2308 TC9 asks for no excess when the goods sent back are all that is too much', async () => {
    const { orderLineIds } = await declareDelivery(['100']);
    const counted = [{ orderLineId: orderLineIds[0] ?? '', counted: '110', wrong: '10' }];

    await confirmCount(await saveCount(null, counted), { user: approver(), inventory });

    expect(postedQuantities(inventory)).toEqual(['100']);
  });

  it('#2308 TC11 #2386 TC2 asks a second person, and no excess, for 86 good of 86 expected when 10 more are wrong', async () => {
    const { expectedReceiptId, orderLineIds } = await declareDelivery(['86'], ['100']);
    const counted = [{ orderLineId: orderLineIds[0] ?? '', counted: '96', wrong: '10' }];

    const id = await saveCount(expectedReceiptId, counted);
    await expect(confirmAsClerk(inventory, id)).rejects.toMatchObject(approvalRequired);
    await confirmCount(id, { user: approver(), inventory });

    expect(postedQuantities(inventory)).toEqual(['86']);
  });

  it('#2386 TC2 needs a second person for 5 of 86 damaged without an expected receipt', async () => {
    const [draft] = await twoDrafts({ counted: '86', damaged: '5' });

    await expect(confirmAsClerk(inventory, draft)).rejects.toMatchObject(approvalRequired);
    expect(postedQuantities(inventory)).toEqual([]);
  });

  it('#2308 TC10 takes no single wrong piece as the reason for 86 too many', async () => {
    const { orderLineIds } = await declareDelivery(['86']);
    const orderLineId = orderLineIds[0] ?? '';
    const first = await saveCount(null, [{ orderLineId, counted: '86' }]);
    const second = await saveCount(null, [{ orderLineId, counted: '86', wrong: '1' }]);
    await confirmAsClerk(inventory, first);

    await expect(confirmCount(second, { user: approver(), inventory })).rejects.toMatchObject({
      fields: [{ field: 'lines.0.discrepancies' }],
    });
  });
});

describe('an order line that two expected receipts name', () => {
  let inventory: FakeInventory;

  beforeEach(async () => {
    await createSeries(home());
    inventory = new FakeInventory();
  });

  /** Two expected receipts of 43 for one order line of 86. */
  async function declareHalves() {
    const { expectedReceiptId, orderLineIds } = await declareDelivery(['43'], ['86']);
    const orderLineId = orderLineIds[0] ?? '';
    return { orderLineId, first: expectedReceiptId, second: await declareMore(orderLineId, '43') };
  }

  it('#2301 TC5 #2326 TC1 needs no second person for two halves that complete it', async () => {
    const { orderLineId, first, second } = await declareHalves();
    for (const expectedReceiptId of [first, second]) {
      const half = await saveCount(expectedReceiptId, [{ orderLineId, counted: '43' }]);
      expect((await confirmAsClerk(inventory, half)).data.status).toBe('confirmed');
    }

    expect(postedQuantities(inventory)).toEqual(['43', '43']);
  });

  it('#2326 TC2 needs a second person when the second half brings the whole order line', async () => {
    const { orderLineId, first, second } = await declareHalves();
    const half = await saveCount(first, [{ orderLineId, counted: '43' }]);
    const whole = await saveCount(second, [{ orderLineId, counted: '86', excess: '43' }]);
    await confirmAsClerk(inventory, half);

    await expect(confirmAsClerk(inventory, whole)).rejects.toMatchObject(approvalRequired);
    expect(postedQuantities(inventory)).toEqual(['43']);
  });
});

describe('an order line that another transaction holds', () => {
  it('#2326 TC3 makes a confirm wait until it is free', async () => {
    await createSeries(home());
    const inventory = new FakeInventory();
    const { orderLineIds } = await declareDelivery(['86']);
    const [orderLineId = ''] = orderLineIds;
    const draft = await saveCount(null, [{ orderLineId, counted: '86' }]);

    // In an object, so that the transaction ends without waiting for the confirm it holds up.
    const { confirm } = await readAs(home().user, async (tx) => {
      await lockOrderLines(tx, orderLineIds);
      const started = confirmAsClerk(inventory, draft);
      expect(await stillPending(started, WAIT_MS)).toBe(true);
      expect(postedQuantities(inventory)).toEqual([]);
      return { confirm: started };
    });

    expect((await confirm).data.status).toBe('confirmed');
  });

  it('#2326 TC4 lets a draft of it be saved', async () => {
    await createSeries(home());
    const { orderLineIds } = await declareDelivery(['86']);
    const [orderLineId = ''] = orderLineIds;

    // A save that waits for the order line never returns here, and the test times out.
    const draft = await readAs(home().user, async (tx) => {
      await lockOrderLines(tx, orderLineIds);
      return saveCount(null, [{ orderLineId, counted: '86' }]);
    });

    expect((await storedReceipt(draft)).lines).toHaveLength(1);
  });
});

describe('a delivery of 86 after another goods receipt of its order line', () => {
  let inventory: FakeInventory;

  beforeEach(async () => {
    await createSeries(home());
    inventory = new FakeInventory();
  });

  /** Counts the delivery once the other goods receipt is confirmed, on its own delivery or on none. */
  async function countAfterOther(
    other: { declared?: string; counted: string },
    line: Omit<CountedLine, 'orderLineId'>,
  ): Promise<string> {
    const { expectedReceiptId, orderLineIds } = await declareDelivery(['86']);
    const orderLineId = orderLineIds[0] ?? '';
    const { declared } = other;
    const otherReceiptId = declared === undefined ? null : await declareMore(orderLineId, declared);
    const otherCount = await saveCount(otherReceiptId, [{ orderLineId, counted: other.counted }]);
    await confirmAsClerk(inventory, otherCount);
    return saveCount(expectedReceiptId, [{ orderLineId, ...line }]);
  }

  const shortOf = (quantity: string, disposition: 'claim' | 'accept') => ({
    shorts: [{ quantity, disposition }],
  });

  it('#2359 TC1 refuses a clerk who claims 2 on an order line that is fully received', async () => {
    const second = { declared: '2', counted: '2' };
    const claiming = await countAfterOther(second, { counted: '84', ...shortOf('2', 'claim') });

    await expect(confirmAsClerk(inventory, claiming)).rejects.toMatchObject({
      fields: [{ message: expect.stringContaining('2 EA claimed, at most 0 EA possible') }],
    });
    expect(postedQuantities(inventory)).toEqual(['2']);
  });

  it('#2359 TC1 confirms the 84 once the 2 are accepted as short', async () => {
    const second = { declared: '2', counted: '2' };
    const accepting = await countAfterOther(second, { counted: '84', ...shortOf('2', 'accept') });

    await confirmAsClerk(inventory, accepting);

    expect(postedQuantities(inventory)).toEqual(['2', '84']);
  });

  /** 80 more than the order line has open, with the 6 that this delivery lacks. */
  const lateDelivery = (disposition: 'claim' | 'accept') =>
    countAfterOther(
      { counted: '86' },
      { counted: '80', excess: '80', ...shortOf('6', disposition) },
    );

  it('#2359 TC5 refuses to claim what a late delivery lacks once the order line is filled', async () => {
    const claiming = await lateDelivery('claim');

    await expect(confirmCount(claiming, { user: approver(), inventory })).rejects.toMatchObject({
      fields: [{ message: expect.stringContaining('6 EA claimed, at most 0 EA possible') }],
    });
    expect(postedQuantities(inventory)).toEqual(['86']);
  });

  it('#2359 TC5 confirms the late delivery once its shortage is accepted', async () => {
    const accepting = await lateDelivery('accept');

    await confirmCount(accepting, { user: approver(), inventory });

    expect(postedQuantities(inventory)).toEqual(['86', '80']);
  });
});
