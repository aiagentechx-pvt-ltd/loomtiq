import { purchasingCommandErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { readGoodsReceipt } from '../../application/read-goods-receipt';
import { createSeries, home } from './command-fixture';
import { storedReceipt } from './receiving-fixture';
import { FakeInventory } from './fake-inventory';
import {
  approver,
  confirmAsClerk,
  confirmCount,
  declareDelivery,
  postedQuantities,
  withoutApprove,
  readerAtDesk,
  saveCount,
  type CountedLine,
} from './parts-desk';

const approvalRequired = {
  fields: [{ field: 'lines.0', message: purchasingCommandErrors.approvalRequired.message }],
};

/** Two drafts without an expected receipt, each counting this much of one order line open for 86. */
async function twoDrafts(count: Omit<CountedLine, 'orderLineId'>): Promise<[string, string]> {
  const { orderLineIds } = await declareDelivery(['86']);
  const line = { orderLineId: orderLineIds[0] ?? '', ...count };
  return [await saveCount(null, [line]), await saveCount(null, [line])];
}

describe('two drafts of one order line', () => {
  let inventory: FakeInventory;

  beforeEach(async () => {
    await createSeries(home());
    inventory = new FakeInventory();
  });

  const read = (goodsReceiptId: string) => readGoodsReceipt(readerAtDesk(), goodsReceiptId);

  it('#2301 TC1 needs a second person once the first draft took all that was open', async () => {
    const [first, second] = await twoDrafts({ counted: '86' });
    await confirmAsClerk(inventory, first);

    await expect(confirmAsClerk(inventory, second)).rejects.toMatchObject(approvalRequired);
    expect(postedQuantities(inventory)).toEqual(['86']);
    await confirmCount(second, { user: approver(), inventory });
    expect(postedQuantities(inventory)).toEqual(['86', '86']);
  });

  it('#2301 TC3 reads a draft against what is open now', async () => {
    const [first, second] = await twoDrafts({ counted: '86' });
    expect((await read(second)).needsApproval).toBe(false);
    await confirmAsClerk(inventory, first);

    expect(await read(second)).toMatchObject({
      needsApproval: true,
      lines: [{ toleranceCheck: { openQuantity: { value: '0' }, result: 'over' } }],
    });
  });

  it('#2301 says who confirmed on the line whose open quantity the confirm changed', async () => {
    const [first, second] = await twoDrafts({ counted: '86' });
    await confirmAsClerk(inventory, first);
    await confirmCount(second, { user: approver(), inventory });

    const { lines } = await storedReceipt(second);
    expect(lines).toMatchObject([{ updatedBy: approver().id, createdBy: home().user.id }]);
  });

  it('#2301 TC2 confirms one and refuses the other when a clerk confirms both at once', async () => {
    const drafts = await twoDrafts({ counted: '86' });

    const outcomes = await Promise.allSettled(drafts.map((id) => confirmAsClerk(inventory, id)));

    expect(outcomes.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
    expect(outcomes.find(({ status }) => status === 'rejected')).toMatchObject({
      reason: approvalRequired,
    });
  });

  it('#2301 TC4 reads a confirmed goods receipt as its own confirm judged it', async () => {
    const [first, second] = await twoDrafts({ counted: '86' });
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

  it('#2301 TC5 needs no second person for the half that completes the order line', async () => {
    // The first draft leaves half of the order line open, which is itself for a second person.
    const [first, second] = await twoDrafts({
      counted: '43',
      shorts: [{ quantity: '43', disposition: 'claim' }],
    });
    await confirmCount(first, { user: approver(), inventory });

    expect((await confirmAsClerk(inventory, second)).data.status).toBe('confirmed');
    expect(postedQuantities(inventory)).toEqual(['43', '43']);
  });

  it('#2301 TC6 answers a confirm that is sent again with the stored result', async () => {
    const [first] = await twoDrafts({ counted: '86' });
    const sent = { granted: withoutApprove, commandId: uuidv7(), inventory };

    const confirmed = await confirmCount(first, sent);
    const again = await confirmCount(first, sent);

    expect(again.data).toEqual(confirmed.data);
    expect(postedQuantities(inventory)).toEqual(['86']);
  });
});
