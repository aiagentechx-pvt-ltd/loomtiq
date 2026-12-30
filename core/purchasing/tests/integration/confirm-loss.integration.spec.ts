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
  fields: [{ message: expect.stringContaining(purchasingCommandErrors.approvalRequired.message) }],
};

/** The refusal of a clerk alone, with its cause. */
const refusalNaming = (cause: string) => ({
  refusalCode: purchasingCommandErrors.approvalRequired.code,
  fields: [{ message: `${purchasingCommandErrors.approvalRequired.message} (${cause})` }],
});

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

  it('#2390 TC1 #2392 TC4 needs a second person for 4 short and 4 damaged of 86', async () => {
    const savePart = await deliveryOf('86');
    const id = await savePart({ counted: '82', shorts: [claimed('4')], damaged: '4' });

    expect((await readGoodsReceipt(readerAtDesk(), id)).needsApproval).toBe(true);
    await expect(confirmAsClerk(id)).rejects.toMatchObject(
      refusalNaming('short, damaged and wrong goods: 8 EA of 86 EA due'),
    );
    expect(postedQuantities(inventory)).toEqual([]);

    await confirmCount(id, { user: approver(), inventory });
    expect(postedQuantities(inventory)).toEqual(['78']);
  });

  it('#2392 TC4 names the count when that is beyond the tolerance', async () => {
    const savePart = await deliveryOf('100');
    const id = await savePart({ counted: '80', shorts: [claimed('10'), keptOpen('10')] });

    await expect(confirmAsClerk(id)).rejects.toMatchObject(
      refusalNaming('the count: 80 EA counted, 10 EA kept open, 100 EA expected'),
    );
  });

  it('#2392 TC4 names the count when the shortages of all parts are beyond the tolerance', async () => {
    const savePart = await deliveryOf('100');
    await confirmAsClerk(await savePart({ counted: '46', shorts: [claimed('4'), keptOpen('50')] }));
    const second = await savePart({ counted: '48', shorts: [claimed('2')] });

    await expect(confirmAsClerk(second)).rejects.toMatchObject(
      refusalNaming('the count: 6 EA short of 100 EA declared, over all parts of the delivery'),
    );
  });

  it('#2390 TC1 needs no second person for 2 short and 2 damaged of 86', async () => {
    const savePart = await deliveryOf('86');

    await confirmAsClerk(await savePart({ counted: '84', shorts: [claimed('2')], damaged: '2' }));

    expect(postedQuantities(inventory)).toEqual(['82']);
  });

  it('#2390 TC2 #2392 TC4 adds up the damaged goods of the parts of 100', async () => {
    const savePart = await deliveryOf('100');
    await confirmAsClerk(await savePart({ counted: '25', shorts: [keptOpen('75')], damaged: '4' }));
    const second = await savePart({ counted: '25', shorts: [keptOpen('50')], damaged: '3' });

    expect((await readGoodsReceipt(readerAtDesk(), second)).needsApproval).toBe(true);
    await expect(confirmAsClerk(second)).rejects.toMatchObject(
      refusalNaming(
        'short, damaged and wrong goods: 7 EA of 100 EA declared, over all parts of the delivery',
      ),
    );
  });

  it('#2399 TC1 lets a clerk alone confirm 5 damaged of 100, and not 4 more', async () => {
    const savePart = await deliveryOf('100');
    await confirmAsClerk(await savePart({ counted: '10', shorts: [keptOpen('90')], damaged: '5' }));
    expect(postedQuantities(inventory)).toEqual(['5']);

    const second = await savePart({ counted: '40', shorts: [keptOpen('50')], damaged: '4' });

    await expect(confirmAsClerk(second)).rejects.toMatchObject(
      refusalNaming(
        'short, damaged and wrong goods: 9 EA of 100 EA declared, over all parts of the delivery',
      ),
    );
    expect(postedQuantities(inventory)).toEqual(['5']);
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
