import { purchasingCommandErrors } from '@loomtiq/contracts';
import { readGoodsReceipt } from '../../application/read-goods-receipt';
import { createSeries, home } from './command-fixture';
import { FakeInventory } from './fake-inventory';
import {
  approver,
  confirmCount,
  declareDelivery,
  postedQuantities,
  readerAtDesk,
  saveCount,
  withoutApprove,
  type CountedLine,
} from './parts-desk';

const approvalRequired = {
  fields: [{ message: purchasingCommandErrors.approvalRequired.message }],
};

const claimed = (quantity: string) => ({ quantity, disposition: 'claim' as const });
const keptOpen = (quantity: string) => ({ quantity, disposition: 'keep_open' as const });

describe('what a clerk alone can let disappear of a delivery', () => {
  let inventory: FakeInventory;

  beforeEach(async () => {
    await createSeries(home());
    inventory = new FakeInventory();
  });

  const confirmAsClerk = (id: string) => confirmCount(id, { granted: withoutApprove, inventory });

  /** Saves drafts of one delivery, one after the other. */
  async function deliveryOf(declared: string) {
    const { expectedReceiptId, orderLineIds } = await declareDelivery([declared]);
    return (part: Omit<CountedLine, 'orderLineId'>) =>
      saveCount(expectedReceiptId, [{ orderLineId: orderLineIds[0] ?? '', ...part }]);
  }

  it('#2390 TC1 needs a second person for 4 short and 4 damaged of 86', async () => {
    const savePart = await deliveryOf('86');
    const id = await savePart({ counted: '82', shorts: [claimed('4')], damaged: '4' });

    expect((await readGoodsReceipt(readerAtDesk(), id)).needsApproval).toBe(true);
    await expect(confirmAsClerk(id)).rejects.toMatchObject(approvalRequired);
    expect(postedQuantities(inventory)).toEqual([]);

    await confirmCount(id, { user: approver(), inventory });
    expect(postedQuantities(inventory)).toEqual(['78']);
  });

  it('#2390 TC1 needs no second person for 2 short and 2 damaged of 86', async () => {
    const savePart = await deliveryOf('86');

    await confirmAsClerk(await savePart({ counted: '84', shorts: [claimed('2')], damaged: '2' }));

    expect(postedQuantities(inventory)).toEqual(['82']);
  });

  it('#2390 TC2 adds up the damaged goods of the parts of 100', async () => {
    const savePart = await deliveryOf('100');
    await confirmAsClerk(await savePart({ counted: '25', shorts: [keptOpen('75')], damaged: '4' }));
    const second = await savePart({ counted: '25', shorts: [keptOpen('50')], damaged: '3' });

    expect((await readGoodsReceipt(readerAtDesk(), second)).needsApproval).toBe(true);
    await expect(confirmAsClerk(second)).rejects.toMatchObject(approvalRequired);
  });

  it('#2390 TC2 judges a confirmed part by the damaged goods before it, not after', async () => {
    const savePart = await deliveryOf('100');
    const first = await savePart({ counted: '25', shorts: [keptOpen('75')], damaged: '4' });
    await confirmAsClerk(first);
    const second = await savePart({ counted: '75', damaged: '3' });
    await confirmCount(second, { user: approver(), inventory });

    expect((await readGoodsReceipt(readerAtDesk(), first)).needsApproval).toBe(false);
    expect((await readGoodsReceipt(readerAtDesk(), second)).needsApproval).toBe(true);
  });

  it('#2390 TC3 adds a shortage closed before to the damaged goods of the next part', async () => {
    const savePart = await deliveryOf('100');
    await confirmAsClerk(await savePart({ counted: '17', shorts: [keptOpen('80'), claimed('3')] }));

    await expect(
      confirmAsClerk(await savePart({ counted: '80', damaged: '3' })),
    ).rejects.toMatchObject(approvalRequired);
  });

  it('#2390 TC4 needs no second person for a part that loses nothing more', async () => {
    const savePart = await deliveryOf('100');
    const first = await savePart({ counted: '50', shorts: [keptOpen('50')], damaged: '10' });
    await confirmCount(first, { user: approver(), inventory });

    await confirmAsClerk(await savePart({ counted: '50' }));

    expect(postedQuantities(inventory)).toEqual(['40', '50']);
  });
});
