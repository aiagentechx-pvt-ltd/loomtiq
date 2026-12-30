import { purchasingCommandErrors, supplierClaimErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { executeCommand } from '@loomtiq/write';
import { readGoodsReceipt, readSupplierClaim, saveGoodsReceiptDraftCommand } from '../../index';
import { supplierClaim } from '../../infra/claim-schema';
import { agreed, claimedShort, orderWithOpenClaim, settle, storedClaims } from './claims-desk';
import { callerWith, createSeries, database, home, readAs } from './command-fixture';
import {
  approver,
  confirmCount,
  declareDelivery,
  declareMore,
  draftLineOf,
  hostOptions,
  parties,
  readerAtDesk,
  saveCount,
  withoutApprove,
  type CountedLine,
} from './parts-desk';

const refusal = ({ code }: { code: string }, field: string, words: string) => ({
  refusalCode: code,
  fields: [{ field, message: expect.stringContaining(words) as string }],
});

const isOfAnotherLine = {
  fields: [
    { field: 'lines.0.replacesClaims.0', message: 'This claim is not for this order line.' },
  ],
};

/** The first delivery claimed 10, and a second delivery of `declared` is counted as said. */
async function saveReplacement(
  declared: string,
  linesOf: (claimed: { claimId: string; orderLineId: string }) => readonly CountedLine[],
) {
  const { claim, orderLineId } = await orderWithOpenClaim();
  const expectedReceiptId = await declareMore(orderLineId, declared);
  const goodsReceiptId = await saveCount(
    expectedReceiptId,
    linesOf({ claimId: claim.id, orderLineId }),
  );
  return { claim, orderLineId, expectedReceiptId, goodsReceiptId };
}

/** One lot of 10 that replaces this much of the claim. */
const tenReplacing = (quantity: string) =>
  saveReplacement('10', ({ claimId, orderLineId }) => [
    { orderLineId, counted: '10', replaces: [{ claimId, quantity }] },
  ]);

const replacedOn = async (goodsReceiptId: string) =>
  (await readGoodsReceipt(readerAtDesk(), goodsReceiptId)).lines.map((line) => line.replacesClaims);

describe('goods that replace an earlier claim', () => {
  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
  });

  /** Saves the draft again, with the same line and this said about claims. */
  async function saveAgain(
    draft: Awaited<ReturnType<typeof tenReplacing>>,
    version: number,
    change: Partial<Pick<CountedLine, 'replaces' | 'orderLineId'>> = {},
  ) {
    const { goodsReceiptId, expectedReceiptId, orderLineId } = draft;
    const [stored] = (await readGoodsReceipt(readerAtDesk(), goodsReceiptId)).lines;
    const line = draftLineOf({ orderLineId, counted: '10', ...change });
    await executeCommand(
      await callerWith(home().user),
      saveGoodsReceiptDraftCommand(hostOptions()),
      {
        commandId: uuidv7(),
        supplierId: parties.supplierId,
        expectedReceiptId,
        deliveryNoteRef: null,
        vehicleRef: null,
        goodsReceiptId,
        expectedVersion: version,
        lines: [{ ...line, lineId: stored?.lineId ?? null }],
      },
    );
  }

  it('#2417 TC1 a draft line keeps the claims its goods replace', async () => {
    const draft = await tenReplacing('6');
    const kept = [[{ claimId: draft.claim.id, quantity: { value: '6', unit: 'EA' } }]];
    expect(await replacedOn(draft.goodsReceiptId)).toEqual(kept);

    await saveAgain(draft, 1);
    expect(await replacedOn(draft.goodsReceiptId)).toEqual(kept);

    await saveAgain(draft, 2, { replaces: [] });
    expect(await replacedOn(draft.goodsReceiptId)).toEqual([[]]);
  });

  it('#2417 TC1 a stored line that now counts another order line loses its claims', async () => {
    const draft = await tenReplacing('10');
    const [otherOrderLineId = ''] = (await declareDelivery(['10'])).orderLineIds;

    await saveAgain(draft, 1, { orderLineId: otherOrderLineId });

    expect(await replacedOn(draft.goodsReceiptId)).toEqual([[]]);
  });

  it('#2417 TC5 refuses to settle a claim of an order line that the goods receipt does not bring', async () => {
    const { goodsReceiptId } = await tenReplacing('10');
    const [otherOrderLineId] = (await declareDelivery(['10'])).orderLineIds;
    await readAs(home().user, (tx) =>
      tx.update(supplierClaim).set({ purchaseOrderLineId: otherOrderLineId }),
    );

    await expect(confirmCount(goodsReceiptId)).rejects.toMatchObject(
      refusal(supplierClaimErrors.receiptSettlesTooMuch, 'lines.0.replacesClaims', '0 EA accepted'),
    );
    expect(await storedClaims()).toMatchObject([{ status: 'open' }]);
  });

  it('#2417 TC2 refuses to save a claim of another order line', async () => {
    const { claim } = await orderWithOpenClaim();
    const { expectedReceiptId, orderLineIds } = await declareDelivery(['10']);
    const [orderLineId = ''] = orderLineIds;

    await expect(
      saveCount(expectedReceiptId, [
        { orderLineId, counted: '10', replaces: [{ claimId: claim.id, quantity: '1' }] },
      ]),
    ).rejects.toMatchObject(isOfAnotherLine);
  });

  it('#2417 TC2 refuses to save more than is open of a claim, over all lots', async () => {
    await expect(tenReplacing('10.5')).rejects.toMatchObject(
      refusal(supplierClaimErrors.settlesMoreThanOpen, 'lines.0.replacesClaims.0', '10 EA open'),
    );
    await expect(
      saveReplacement('20', ({ claimId, orderLineId }) =>
        ['10', '10'].map((counted) => ({
          orderLineId,
          counted,
          replaces: [{ claimId, quantity: '6' }],
        })),
      ),
    ).rejects.toMatchObject(
      refusal(supplierClaimErrors.settlesMoreThanOpen, 'lines.0.replacesClaims.0', '12 EA settled'),
    );
  });

  it('#2417 TC2 refuses to save a claim that is settled, or of goods that were too many', async () => {
    const { claim, orderLineId } = await orderWithOpenClaim();
    const line = { orderLineId, counted: '10', replaces: [{ claimId: claim.id, quantity: '1' }] };
    const expectedReceiptId = await declareMore(orderLineId, '10');

    await readAs(home().user, (tx) => tx.update(supplierClaim).set({ kind: 'excess' }));
    await expect(saveCount(expectedReceiptId, [line])).rejects.toMatchObject({
      refusalCode: supplierClaimErrors.excessSettledWithGoods.code,
    });

    await settle(claim, '10', agreed);
    await readAs(home().user, (tx) => tx.update(supplierClaim).set({ kind: 'short' }));
    await expect(saveCount(expectedReceiptId, [line])).rejects.toMatchObject(
      refusal(supplierClaimErrors.claimNotOpen, 'lines.0.replacesClaims.0', 'settled'),
    );
  });

  it('#2417 TC3 a confirm settles the claim with its own goods, one entry over all lots', async () => {
    const { claim, goodsReceiptId } = await saveReplacement('10', ({ claimId, orderLineId }) => [
      { orderLineId, counted: '4', replaces: [{ claimId, quantity: '3' }] },
      { orderLineId, counted: '6', replaces: [{ claimId, quantity: '6' }] },
    ]);
    await confirmCount(goodsReceiptId);

    expect(await readSupplierClaim(readerAtDesk(), claim.id)).toMatchObject({
      status: 'partly_settled',
      openQuantity: { value: '1', unit: 'EA' },
      entries: [
        {
          kind: 'settled_with_goods',
          quantity: { value: '9', unit: 'EA' },
          goodsReceipt: { id: goodsReceiptId },
        },
      ],
    });
  });

  it('#2417 TC3 what falls short again can be claimed, because the old claim is settled first', async () => {
    // 60 of the order are open: with the old claim of 10 still open only 10 of the 20 could be claimed.
    const { goodsReceiptId } = await saveReplacement('60', ({ claimId, orderLineId }) => [
      {
        orderLineId,
        counted: '40',
        shorts: claimedShort('20'),
        replaces: [{ claimId, quantity: '10' }],
      },
    ]);
    await confirmCount(goodsReceiptId, { user: approver() });

    expect(await storedClaims()).toMatchObject([
      { status: 'settled', openValue: '0.000000' },
      { status: 'open', openValue: '20.000000' },
    ]);
  });

  it('#2417 TC4 refuses a confirm that settles without the approval right, within the tolerance too', async () => {
    const { goodsReceiptId } = await tenReplacing('10');

    await expect(confirmCount(goodsReceiptId, { granted: withoutApprove })).rejects.toMatchObject(
      refusal(
        purchasingCommandErrors.approvalRequired,
        'lines.0.replacesClaims',
        'only a person with the approval right settles a claim',
      ),
    );
    expect(await storedClaims()).toMatchObject([{ status: 'open', openValue: '10.000000' }]);
  });

  it('#2417 TC5 refuses a confirm that settles more than it accepts of the order line', async () => {
    const { goodsReceiptId } = await saveReplacement('10', ({ claimId, orderLineId }) => [
      { orderLineId, counted: '10', damaged: '3', replaces: [{ claimId, quantity: '8' }] },
    ]);

    await expect(confirmCount(goodsReceiptId, { user: approver() })).rejects.toMatchObject(
      refusal(supplierClaimErrors.receiptSettlesTooMuch, 'lines.0.replacesClaims', '7 EA accepted'),
    );
  });

  it('#2417 TC5 refuses a confirm when the claim was settled in the meantime', async () => {
    const { claim, goodsReceiptId } = await tenReplacing('10');
    await settle(claim, '10', agreed);

    await expect(confirmCount(goodsReceiptId)).rejects.toMatchObject(
      refusal(supplierClaimErrors.claimNotOpen, 'lines.0.replacesClaims', 'settled'),
    );
  });
});
