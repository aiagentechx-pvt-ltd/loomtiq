import { eq } from 'drizzle-orm';
import { purchasingCommandErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { httpWriteFailure } from '../../api/write-error.filter';
import { PurchasingRefusal } from '../../application/errors';
import { readGoodsReceipt } from '../../application/read-goods-receipt';
import { goodsReceiptDiscrepancy } from '../../infra/schema';
import { createSeries, home, readAs } from './command-fixture';
import { FakeInventory } from './fake-inventory';
import {
  approver,
  confirmAsClerk,
  confirmCount,
  declareDelivery,
  postedQuantities,
  progressOf,
  readerAtDesk,
  saveCount,
  type CountedLine,
} from './parts-desk';
import { linkSecondDraft, storedReceipt } from './receiving-fixture';

/** A draft of a delivery that declares `declared` of an order line with `ordered` open. */
async function countOf(
  delivery: { declared: string; ordered?: string },
  line: Omit<CountedLine, 'orderLineId'>,
): Promise<string> {
  const { declared, ordered = declared } = delivery;
  const { expectedReceiptId, orderLineIds } = await declareDelivery([declared], [ordered]);
  return saveCount(expectedReceiptId, [{ orderLineId: orderLineIds[0] ?? '', ...line }]);
}

/** The refusal of the last saver who holds the approve permission. Its cause follows the message. */
const samePersonRefused = {
  refusalCode: purchasingCommandErrors.samePersonApproval.code,
  fields: [
    {
      field: 'lines.0',
      message: expect.stringContaining(purchasingCommandErrors.samePersonApproval.message),
    },
  ],
};

/** The refusal of a clerk alone. Its cause follows the message. */
const needsApproval = {
  refusalCode: purchasingCommandErrors.approvalRequired.code,
  fields: [
    {
      field: 'lines.0',
      message: expect.stringContaining(purchasingCommandErrors.approvalRequired.message),
    },
  ],
};

const claimsTooMuch = {
  fields: [
    {
      field: 'lines.0.discrepancies',
      message: expect.stringContaining('claimed as short than is missing now'),
    },
  ],
};

describe('the tolerance of a part', () => {
  let inventory: FakeInventory;

  beforeEach(async () => {
    await createSeries(home());
    inventory = new FakeInventory();
  });

  it('#2096 TC1 needs no second person when the whole shortage is kept open', async () => {
    const id = await countOf(
      { declared: '86' },
      { counted: '82', shorts: [{ quantity: '4', disposition: 'keep_open' }] },
    );

    await confirmAsClerk(inventory, id);

    expect((await storedReceipt(id)).receipt?.status).toBe('confirmed');
    expect(postedQuantities(inventory)).toEqual(['82']);
  });

  it('#2096 TC1 needs no second person when most of the delivery is kept open', async () => {
    const id = await countOf(
      { declared: '86' },
      { counted: '40', shorts: [{ quantity: '46', disposition: 'keep_open' }] },
    );

    expect((await confirmAsClerk(inventory, id)).data.status).toBe('confirmed');
  });

  it('#2399 TC2 #2403 TC1 answers the last saver who may approve with 422, its own code and the cause', async () => {
    const id = await countOf(
      { declared: '86' },
      { counted: '70', shorts: [{ quantity: '16', disposition: 'claim' }] },
    );

    const refused: unknown = await confirmCount(id).catch((error: unknown) => error);

    expect(refused).toBeInstanceOf(PurchasingRefusal);
    if (!(refused instanceof PurchasingRefusal)) return;
    expect(httpWriteFailure(refused)).toMatchObject({
      status: 422,
      body: {
        code: purchasingCommandErrors.samePersonApproval.code,
        fields: [
          {
            field: 'lines.0',
            message: `${purchasingCommandErrors.samePersonApproval.message} (the count: 70 EA counted, 86 EA expected)`,
          },
        ],
      },
    });
  });

  it('#2096 TC2 TC8 needs a second person when a large shortage is claimed, and posts the count', async () => {
    const id = await countOf(
      { declared: '86' },
      { counted: '70', shorts: [{ quantity: '16', disposition: 'claim' }] },
    );

    await expect(confirmAsClerk(inventory, id)).rejects.toMatchObject(needsApproval);
    await expect(confirmCount(id)).rejects.toMatchObject(samePersonRefused);
    await confirmCount(id, { user: approver(), inventory });
    expect(postedQuantities(inventory)).toEqual(['70']);
  });

  it('#2096 TC3 needs no second person for a packing list of part of the order', async () => {
    const id = await countOf({ declared: '40', ordered: '100' }, { counted: '40' });

    expect((await confirmAsClerk(inventory, id)).data.status).toBe('confirmed');
  });

  it('#2096 TC4 judges an excess against the open quantity of the order line', async () => {
    const delivery = { declared: '40', ordered: '100' };
    const fits = await countOf(delivery, { counted: '104', excess: '64' });
    const tooMuch = await countOf(delivery, { counted: '106', excess: '66' });

    expect((await confirmAsClerk(inventory, fits)).data.status).toBe('confirmed');
    await expect(confirmAsClerk(inventory, tooMuch)).rejects.toMatchObject(needsApproval);
  });

  it('#2096 TC5 judges a goods receipt without an expected receipt against the order line', async () => {
    const { orderLineIds } = await declareDelivery(['40'], ['100']);
    const countWithoutList = (counted: string, claimed: string) =>
      saveCount(null, [
        {
          orderLineId: orderLineIds[0] ?? '',
          counted,
          shorts: [{ quantity: claimed, disposition: 'claim' }],
        },
      ]);

    await expect(
      confirmAsClerk(inventory, await countWithoutList('94', '6')),
    ).rejects.toMatchObject(needsApproval);
    const within = await confirmAsClerk(inventory, await countWithoutList('95', '5'));
    expect(within.data.status).toBe('confirmed');
  });

  it('#2096 TC6 needs a second person when the count and the quantity kept open are too little', async () => {
    const id = await countOf(
      { declared: '86' },
      {
        counted: '70',
        shorts: [
          { quantity: '10', disposition: 'keep_open' },
          { quantity: '6', disposition: 'claim' },
        ],
      },
    );

    await expect(confirmAsClerk(inventory, id)).rejects.toMatchObject(needsApproval);
  });

  it('#2096 TC7 refuses a draft that keeps more open than is missing', async () => {
    const id = await countOf(
      { declared: '86' },
      { counted: '82', shorts: [{ quantity: '4', disposition: 'keep_open' }] },
    );
    await readAs(home().user, (tx) =>
      tx
        .update(goodsReceiptDiscrepancy)
        .set({ quantityValue: '5' })
        .where(eq(goodsReceiptDiscrepancy.disposition, 'keep_open')),
    );

    await expect(confirmAsClerk(inventory, id)).rejects.toMatchObject({
      fields: [
        {
          field: 'lines.0.discrepancies.0.quantity',
          message: purchasingCommandErrors.keepOpenBeyondShortage.message,
        },
      ],
    });
    expect(inventory.receiveCalls).toEqual([]);
  });

  describe('with the shortages of the parts before', () => {
    let savePart: (part: Omit<CountedLine, 'orderLineId'>) => Promise<string>;

    beforeEach(async () => {
      const { expectedReceiptId, orderLineIds } = await declareDelivery(['100']);
      savePart = (part) =>
        saveCount(expectedReceiptId, [{ orderLineId: orderLineIds[0] ?? '', ...part }]);
    });

    /** Two parts of 100 pieces that each leave 3 short for good; the first is confirmed. */
    async function twoPartsEach3Short() {
      const first = await savePart({
        counted: '17',
        shorts: [
          { quantity: '80', disposition: 'keep_open' },
          { quantity: '3', disposition: 'claim' },
        ],
      });
      await confirmAsClerk(inventory, first);
      const second = await savePart({
        counted: '77',
        shorts: [{ quantity: '3', disposition: 'claim' }],
      });
      return { first, second };
    }

    it('#2182 judges a confirmed part by what was closed before it, not after', async () => {
      const { first, second } = await twoPartsEach3Short();
      await confirmCount(second, { user: approver(), inventory });

      expect((await readGoodsReceipt(readerAtDesk(), first)).needsApproval).toBe(false);
      expect((await readGoodsReceipt(readerAtDesk(), second)).needsApproval).toBe(true);
    });

    it('#2182 TC1 needs a second person at the second of two parts that each leave 3 short', async () => {
      const { second } = await twoPartsEach3Short();
      expect(await readGoodsReceipt(readerAtDesk(), second)).toMatchObject({
        needsApproval: true,
        lines: [{ toleranceCheck: { result: 'under' } }],
      });

      await expect(confirmAsClerk(inventory, second)).rejects.toMatchObject(needsApproval);
      await expect(confirmCount(second)).rejects.toMatchObject(samePersonRefused);
      const approved = await confirmCount(second, { user: approver(), inventory });

      expect(approved.data.status).toBe('confirmed');
    });

    it('#2182 TC1 stops parts without goods from closing the line bit by bit', async () => {
      await confirmAsClerk(
        inventory,
        await savePart({
          counted: '0',
          shorts: [
            { quantity: '95', disposition: 'keep_open' },
            { quantity: '5', disposition: 'claim' },
          ],
        }),
      );
      const second = await savePart({
        counted: '0',
        shorts: [
          { quantity: '91', disposition: 'keep_open' },
          { quantity: '4', disposition: 'claim' },
        ],
      });

      await expect(confirmAsClerk(inventory, second)).rejects.toMatchObject(needsApproval);
    });

    it('#2182 TC2 needs no second person for one part that leaves 4 short', async () => {
      const only = await savePart({
        counted: '96',
        shorts: [{ quantity: '4', disposition: 'claim' }],
      });

      expect((await confirmAsClerk(inventory, only)).data.status).toBe('confirmed');
    });

    it('#2182 needs no second person for a part that leaves nothing more short', async () => {
      const first = await savePart({
        counted: '40',
        shorts: [
          { quantity: '50', disposition: 'keep_open' },
          { quantity: '10', disposition: 'claim' },
        ],
      });
      await confirmCount(first, { user: approver(), inventory });

      const second = await confirmAsClerk(inventory, await savePart({ counted: '50' }));

      expect(second.data.status).toBe('confirmed');
    });
  });

  describe('counted on two lots', () => {
    /** A draft with these lots for a delivery of 86, the whole order line. */
    async function saveLots(...lots: Omit<CountedLine, 'orderLineId'>[]): Promise<string> {
      const { expectedReceiptId, orderLineIds } = await declareDelivery(['86']);
      const orderLineId = orderLineIds[0] ?? '';
      return saveCount(
        expectedReceiptId,
        lots.map((lot) => ({ orderLineId, ...lot })),
      );
    }

    it('#2295 TC1 TC4 needs a second person for two lots of 82 for 86, as the read says', async () => {
      const id = await saveLots({ counted: '82', excess: '78' }, { counted: '82' });

      expect(await readGoodsReceipt(readerAtDesk(), id)).toMatchObject({
        needsApproval: true,
        lines: [{ toleranceCheck: { result: 'over' } }, { toleranceCheck: { result: 'over' } }],
      });
      await expect(confirmAsClerk(inventory, id)).rejects.toMatchObject(needsApproval);
      expect(postedQuantities(inventory)).toEqual([]);
    });

    it('#2295 TC1 #2326 TC6 posts both lots of 82 once a second person confirms', async () => {
      const id = await saveLots({ counted: '82', excess: '78' }, { counted: '82' });

      await confirmCount(id, { user: approver(), inventory });

      expect(postedQuantities(inventory)).toEqual(['82', '82']);
    });

    it('#2295 TC2 TC4 needs no second person for two lots of 43 for 86, as the read says', async () => {
      const id = await saveLots({ counted: '43' }, { counted: '43' });

      expect(await readGoodsReceipt(readerAtDesk(), id)).toMatchObject({
        needsApproval: false,
        lines: [{ toleranceCheck: { result: 'within' } }, { toleranceCheck: { result: 'within' } }],
      });
      expect((await confirmAsClerk(inventory, id)).data.status).toBe('confirmed');
      expect(postedQuantities(inventory)).toEqual(['43', '43']);
    });

    it('#2295 needs no second person when the lots together keep all that is missing open', async () => {
      const lot = { counted: '40', shorts: [{ quantity: '3', disposition: 'keep_open' as const }] };
      const id = await saveLots(lot, lot);

      expect((await confirmAsClerk(inventory, id)).data.status).toBe('confirmed');
    });

    it('#2303 TC1 needs no discrepancy for two lots that complete the order line', async () => {
      const id = await saveLots({ counted: '43' }, { counted: '43' });

      expect((await confirmAsClerk(inventory, id)).data.status).toBe('confirmed');
      expect(postedQuantities(inventory)).toEqual(['43', '43']);
    });

    it('#2340 TC5 closes nothing of a delivery that two lots complete', async () => {
      const { expectedReceiptId, orderLineIds } = await declareDelivery(['86']);
      const half = { orderLineId: orderLineIds[0] ?? '', counted: '43' };

      await confirmAsClerk(inventory, await saveCount(expectedReceiptId, [half, half]));

      expect(await progressOf(expectedReceiptId)).toMatchObject({
        lines: [{ received: '86.000000', closed: '0.000000' }],
      });
    });

    it('#2340 TC3 posts the accepted quantity when damaged goods explain a small shortage', async () => {
      const id = await saveLots({ counted: '43', damaged: '1' }, { counted: '40' });

      expect((await confirmAsClerk(inventory, id)).data.status).toBe('confirmed');
      expect(postedQuantities(inventory)).toEqual(['42', '40']);
    });

    it('#2340 TC4 posts a small excess that is accepted', async () => {
      const id = await saveLots({ counted: '43' }, { counted: '47', excess: '4' });

      expect((await confirmAsClerk(inventory, id)).data.status).toBe('confirmed');
      expect(postedQuantities(inventory)).toEqual(['43', '47']);
    });

    it.each([
      { record: 'too small an excess', lot: { counted: '100', excess: '1' } },
      { record: 'an excess that is sent back', lot: { counted: '100', returned: '1' } },
    ])('#2347 TC1 TC4 refuses 100 for 86 with $record', async ({ lot }) => {
      const id = await saveLots(lot);

      await expect(confirmCount(id, { user: approver(), inventory })).rejects.toMatchObject({
        fields: [
          {
            field: 'lines.0.discrepancies',
            message: expect.stringContaining('for all that is too much: 13 EA more'),
          },
        ],
      });
      expect(postedQuantities(inventory)).toEqual([]);
    });

    it.each([
      { place: 'one lot', lots: [{ counted: '100', excess: '14' }], posted: ['100'] },
      {
        place: 'two lots',
        lots: [
          { counted: '50', excess: '7' },
          { counted: '50', excess: '7' },
        ],
        posted: ['50', '50'],
      },
    ])(
      '#2347 TC2 TC3 posts 100 for 86 with an excess of 14 on $place',
      async ({ lots, posted }) => {
        const id = await saveLots(...lots);

        await confirmCount(id, { user: approver(), inventory });

        expect(postedQuantities(inventory)).toEqual(posted);
      },
    );

    /** Two lots of 40 for 86 that each claim this much of the 6 that are missing. */
    const claimOnBothLots = (quantity: string) => {
      const lot = { counted: '40', shorts: [{ quantity, disposition: 'claim' as const }] };
      return saveLots(lot, lot);
    };

    it('#2348 TC2 TC3 confirms two lots that claim 3 and 3 of the 6 missing', async () => {
      const id = await claimOnBothLots('3');

      const confirmed = await confirmCount(id, { user: approver(), inventory });

      expect(confirmed.data.status).toBe('confirmed');
    });

    it('#2348 TC3 refuses two lots that claim 4 and 4 of the 6 missing', async () => {
      const id = await claimOnBothLots('4');

      await expect(confirmCount(id, { user: approver(), inventory })).rejects.toMatchObject(
        claimsTooMuch,
      );
    });

    it('#2348 refuses to claim the goods that are kept open', async () => {
      const id = await saveLots({
        counted: '40',
        shorts: [
          { quantity: '46', disposition: 'keep_open' },
          { quantity: '46', disposition: 'claim' },
        ],
      });

      await expect(confirmAsClerk(inventory, id)).rejects.toMatchObject(claimsTooMuch);
      expect(postedQuantities(inventory)).toEqual([]);
    });

    it('#2348 TC4 confirms a claim for the goods that another item came for', async () => {
      const shorts = [{ quantity: '6', disposition: 'claim' as const }];
      const id = await saveLots({ counted: '86', wrong: '6', shorts });

      expect((await confirmCount(id, { user: approver(), inventory })).data.status).toBe(
        'confirmed',
      );
      expect(postedQuantities(inventory)).toEqual(['80']);
    });

    it('#2360 TC1 refuses one lot that claims more goods than it counted', async () => {
      const id = await saveLots({ counted: '86', damagedAndClaimed: '86', wrongAndClaimed: '86' });

      await expect(confirmAsClerk(inventory, id)).rejects.toMatchObject({
        fields: [
          {
            field: 'lines.0.discrepancies',
            message: expect.stringContaining('172 EA claimed, 86 EA counted'),
          },
        ],
      });
      expect(postedQuantities(inventory)).toEqual([]);
    });

    it('#2360 TC1 confirms one lot that claims all it counted', async () => {
      const id = await saveLots({ counted: '86', damagedAndClaimed: '86' });

      expect((await confirmCount(id, { user: approver(), inventory })).data.status).toBe(
        'confirmed',
      );
    });

    it('#2359 TC2 refuses to claim damaged goods once more as short', async () => {
      const shorts = [{ quantity: '6', disposition: 'claim' as const }];
      const id = await saveLots({ counted: '86', damagedAndClaimed: '6', shorts });

      await expect(confirmAsClerk(inventory, id)).rejects.toMatchObject(claimsTooMuch);
      expect(postedQuantities(inventory)).toEqual([]);
    });

    const threeClaimedShort = [{ quantity: '3', disposition: 'claim' as const }];

    it.each([
      { record: '86 counted', lot: { counted: '86', returned: '3' } },
      { record: '89 counted and 3 damaged', lot: { counted: '89', damaged: '3', returned: '3' } },
    ])(
      '#2364 TC1 refuses a clerk who claims 3 as short with 3 sent back as excess of $record',
      async ({ lot }) => {
        const id = await saveLots({ ...lot, shorts: threeClaimedShort });

        await expect(confirmAsClerk(inventory, id)).rejects.toMatchObject({
          fields: [{ message: expect.stringContaining('3 EA claimed, at most 0 EA possible') }],
        });
        expect(postedQuantities(inventory)).toEqual([]);
      },
    );

    it.each([
      { kind: 'damaged', lot: { counted: '86', damaged: '3' } },
      { kind: 'wrong', lot: { counted: '86', wrong: '3' } },
    ])('#2364 TC1 confirms a claim for 3 $kind goods that are sent back', async ({ lot }) => {
      const id = await saveLots({ ...lot, shorts: threeClaimedShort });

      expect((await confirmAsClerk(inventory, id)).data.status).toBe('confirmed');
      expect(postedQuantities(inventory)).toEqual(['83']);
    });

    it.each([
      {
        fault: 'an excess that is too small',
        lot: { counted: '100', excess: '1' },
        message:
          'More would be accepted than is expected or open on the order line. Record an excess discrepancy for all that is too much: 13 EA more.',
      },
      {
        fault: 'a claim that is too large',
        lot: { counted: '80', shorts: [{ quantity: '7', disposition: 'claim' as const }] },
        message:
          'More is claimed as short than is missing now: 7 EA claimed, at most 6 EA possible. Accept that shortage instead of claiming it, then claim only what is still missing.',
      },
    ])('#2359 TC3 #2364 TC3 refuses $fault with its quantities and unit', async (refused) => {
      const id = await saveLots(refused.lot);

      await expect(confirmCount(id, { user: approver(), inventory })).rejects.toMatchObject({
        fields: [{ field: 'lines.0.discrepancies', message: refused.message }],
      });
    });

    it.each([
      { place: 'one lot', lots: [{ counted: '100', returned: '15' }] },
      {
        place: 'two lots',
        lots: [
          { counted: '50', returned: '7' },
          { counted: '50', excess: '8' },
        ],
      },
    ])('#2371 TC2 TC3 refuses 15 on record as excess of 100 for 86 on $place', async ({ lots }) => {
      const id = await saveLots(...lots);

      await expect(confirmCount(id, { user: approver(), inventory })).rejects.toMatchObject({
        fields: [{ message: expect.stringContaining('15 EA recorded, at most 14 EA possible') }],
      });
      expect(postedQuantities(inventory)).toEqual([]);
    });

    it('#2371 TC1 refuses a clerk who sends 20 of a complete delivery back as excess', async () => {
      const id = await saveLots({ counted: '86', returned: '20' });

      await expect(confirmAsClerk(inventory, id)).rejects.toMatchObject({
        fields: [
          {
            field: 'lines.0.discrepancies',
            message:
              'More is on record as excess than there is above what is due, without the damaged and wrong goods: 20 EA recorded, at most 0 EA possible. Correct the count, or remove the entry: goods sent back for another reason are damaged or wrong.',
          },
        ],
      });
      expect(postedQuantities(inventory)).toEqual([]);
    });

    it('#2386 TC1 refuses goods that are taken off as damaged and once more as excess', async () => {
      const id = await saveLots({ counted: '90', damaged: '4', returned: '4' });

      await expect(confirmAsClerk(inventory, id)).rejects.toMatchObject({
        fields: [{ message: expect.stringContaining('4 EA recorded, at most 0 EA possible') }],
      });
      expect(postedQuantities(inventory)).toEqual([]);
    });

    it('#2386 TC1 posts 86 of 100 when 10 are damaged and 4 are excess', async () => {
      const id = await saveLots({ counted: '100', damaged: '10', returned: '4' });

      await confirmCount(id, { user: approver(), inventory });

      expect(postedQuantities(inventory)).toEqual(['86']);
    });

    it.each([
      { taken: 'damaged', lots: [{ counted: '86', damaged: '5' }], posted: ['81'] },
      { taken: 'wrong', lots: [{ counted: '86', wrong: '86' }], posted: [] },
      {
        taken: 'damaged and claimed',
        lots: [{ counted: '86', damagedAndClaimed: '5' }],
        posted: ['81'],
      },
      {
        taken: 'damaged on two lots',
        lots: [
          { counted: '43', damaged: '3' },
          { counted: '43', damaged: '2' },
        ],
        posted: ['40', '41'],
      },
    ])(
      '#2386 TC2 needs a second person for more than 5 % of 86 $taken',
      async ({ lots, posted }) => {
        const id = await saveLots(...lots);

        expect(await readGoodsReceipt(readerAtDesk(), id)).toMatchObject({ needsApproval: true });
        await expect(confirmAsClerk(inventory, id)).rejects.toMatchObject(needsApproval);
        await confirmCount(id, { user: approver(), inventory });

        expect(postedQuantities(inventory)).toEqual(posted);
      },
    );

    it('#2386 TC2 needs no second person for 4 of 86 damaged', async () => {
      const id = await saveLots({ counted: '86', damaged: '4' });

      expect(await readGoodsReceipt(readerAtDesk(), id)).toMatchObject({ needsApproval: false });
      expect((await confirmAsClerk(inventory, id)).data.status).toBe('confirmed');
    });

    it('#2386 TC5 confirms two lots whose excess is exactly what is above due', async () => {
      const id = await saveLots({ counted: '50', returned: '6' }, { counted: '50', returned: '8' });

      await confirmCount(id, { user: approver(), inventory });

      expect(postedQuantities(inventory)).toEqual(['44', '42']);
    });

    it('#2371 TC2 posts 86 when the 14 above it are sent back as excess', async () => {
      const id = await saveLots({ counted: '100', returned: '14' });

      await confirmCount(id, { user: approver(), inventory });

      expect(postedQuantities(inventory)).toEqual(['86']);
    });

    it('#2348 TC5 confirms a shortage that is accepted and no longer missing', async () => {
      const id = await saveLots({
        counted: '86',
        shorts: [{ quantity: '6', disposition: 'accept' }],
      });

      expect((await confirmAsClerk(inventory, id)).data.status).toBe('confirmed');
    });

    it('#2303 TC2 asks the first lot for the shortage of the order line', async () => {
      const id = await saveLots({ counted: '40' }, { counted: '40' });

      await expect(confirmCount(id, { user: approver(), inventory })).rejects.toMatchObject({
        fields: [{ field: 'lines.0.discrepancies' }],
      });
      expect(postedQuantities(inventory)).toEqual([]);
    });

    const shortLot = { counted: '40', shorts: [{ quantity: '6', disposition: 'claim' as const }] };
    const otherLot = { counted: '40' };

    it.each([
      { place: 'first', lots: [shortLot, otherLot] },
      { place: 'second', lots: [otherLot, shortLot] },
    ])(
      '#2303 TC3 takes one short discrepancy of the order line on the $place lot',
      async ({ lots }) => {
        const id = await saveLots(...lots);

        const confirmed = await confirmCount(id, { user: approver(), inventory });

        expect(confirmed.data.status).toBe('confirmed');
      },
    );

    it('#2303 TC7 refuses a lot that sends back more than it counted', async () => {
      const id = await saveLots({ counted: '3', returned: '4' }, { counted: '87' });

      await expect(confirmAsClerk(inventory, id)).rejects.toMatchObject({
        fields: [{ field: 'lines.0.discrepancies' }],
      });
      expect(postedQuantities(inventory)).toEqual([]);
    });

    it('#2303 TC7 posts what is expected when the lot that counted the excess sends it back', async () => {
      const id = await saveLots({ counted: '3' }, { counted: '87', returned: '4' });

      expect((await confirmAsClerk(inventory, id)).data.status).toBe('confirmed');
      expect(postedQuantities(inventory)).toEqual(['3', '83']);
    });

    it('#2303 TC8 takes the shortage on a lot that counted nothing', async () => {
      const id = await saveLots(
        { counted: '0', shorts: [{ quantity: '3', disposition: 'claim' }] },
        { counted: '83' },
      );

      expect((await confirmAsClerk(inventory, id)).data.status).toBe('confirmed');
      expect(postedQuantities(inventory)).toEqual(['83']);
    });

    it('#2303 TC8 still confirms an order line of one lot that sends back more than it counted', async () => {
      const id = await saveLots({
        counted: '3',
        damaged: '5',
        shorts: [{ quantity: '83', disposition: 'claim' }],
      });

      const confirmed = await confirmCount(id, { user: approver(), inventory });

      expect(confirmed.data.status).toBe('confirmed');
      expect(postedQuantities(inventory)).toEqual([]);
    });

    it('#2303 TC6 does not explain one order line with the discrepancy of another', async () => {
      const { expectedReceiptId, orderLineIds } = await declareDelivery(['86', '86']);
      const [explained = '', unexplained = ''] = orderLineIds;
      const id = await saveCount(expectedReceiptId, [
        {
          orderLineId: explained,
          counted: '80',
          shorts: [{ quantity: '6', disposition: 'claim' }],
        },
        { orderLineId: unexplained, counted: '80' },
      ]);

      await expect(confirmCount(id, { user: approver(), inventory })).rejects.toMatchObject({
        fields: [{ field: 'lines.1.discrepancies' }],
      });
      expect(postedQuantities(inventory)).toEqual([]);
    });

    it('#2295 TC3 posts the approved lots once when the confirm is sent again', async () => {
      const id = await saveLots({ counted: '82', excess: '78' }, { counted: '82' });
      const sent = { user: approver(), commandId: uuidv7(), inventory };

      const first = await confirmCount(id, sent);
      const again = await confirmCount(id, sent);

      expect(again.data).toEqual(first.data);
      expect(postedQuantities(inventory)).toEqual(['82', '82']);
    });
  });

  it('#2095 TC10 refuses to confirm an old second draft of a received delivery', async () => {
    const { expectedReceiptId, orderLineIds } = await declareDelivery(['86']);
    const whole = [{ orderLineId: orderLineIds[0] ?? '', counted: '86' }];
    const secondDraft = await saveCount(null, whole);
    await confirmAsClerk(inventory, await saveCount(expectedReceiptId, whole));
    await linkSecondDraft(secondDraft, expectedReceiptId);

    await expect(confirmAsClerk(inventory, secondDraft)).rejects.toMatchObject({
      fields: [
        {
          field: 'expectedReceiptId',
          message: purchasingCommandErrors.nothingStillExpected.message,
        },
      ],
    });
    expect(postedQuantities(inventory)).toEqual(['86']);
  });
});
