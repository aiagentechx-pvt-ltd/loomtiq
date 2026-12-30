import { supplierClaimErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { executeCommand } from '@loomtiq/write';
import { readSupplierClaim, readSupplierClaims, withdrawSupplierClaimCommand } from '../../index';
import { supplierClaim } from '../../infra/claim-schema';
import {
  agreed,
  claimedShort,
  orderWithOpenClaim,
  receive,
  replacementOf,
  settle,
  storedClaims,
  withGoodsOf,
} from './claims-desk';
import {
  ALL_KEYS,
  auditedValues,
  callerWith,
  createSeries,
  database,
  home,
  otherBranch,
  readAs,
} from './command-fixture';
import {
  declareMore,
  hostOptions,
  parties,
  readerAtDesk,
  saveCount,
  withoutApprove,
} from './parts-desk';

async function withdraw(claim: { id: string; version: number }, granted = ALL_KEYS) {
  return executeCommand(
    await callerWith(home().user, granted),
    withdrawSupplierClaimCommand(hostOptions({ granted })),
    {
      commandId: uuidv7(),
      claimId: claim.id,
      expectedVersion: claim.version,
      reason: 'Entered by mistake.',
    },
  );
}

const refusal = ({ code }: { code: string }, ...named: string[]) => ({
  refusalCode: code,
  fields: [{ message: expect.stringMatching(named.join('.*')) as string }],
});

/** Turns every stored claim into one for goods that were too many. */
function markAsExcess(): Promise<unknown> {
  return readAs(home().user, (tx) => tx.update(supplierClaim).set({ kind: 'excess' }));
}

const theClaim = async () => {
  const [claim] = await storedClaims();
  if (!claim) {
    throw new Error('nothing was claimed');
  }
  return claim;
};

beforeEach(async () => {
  await database.reset();
  await createSeries(home());
});

describe('settling a claim with goods', () => {
  it('#2415 TC1 settles a part, then the rest, and keeps the history', async () => {
    const { orderLineId, claim } = await orderWithOpenClaim();
    const first = await replacementOf(orderLineId, '4');
    const second = await replacementOf(orderLineId, '6');

    const partly = await settle(claim, '4', withGoodsOf(first));

    expect(partly.data).toMatchObject({
      claimId: claim.id,
      version: claim.version + 1,
      status: 'partly_settled',
      openQuantity: { value: '6', unit: 'EA' },
    });
    await settle(await theClaim(), '6', withGoodsOf(second));
    expect(await theClaim()).toMatchObject({ status: 'settled', openValue: '0.000000' });
    const { entries } = await readSupplierClaim(readerAtDesk(), claim.id);
    expect(entries).toEqual([
      expect.objectContaining({
        kind: 'settled_with_goods',
        quantity: { value: '4', unit: 'EA' },
        goodsReceipt: { id: first, number: expect.any(String) as string },
        reason: null,
        by: { id: home().user.id, name: expect.any(String) as string },
      }),
      expect.objectContaining({ quantity: { value: '6', unit: 'EA' } }),
    ]);
    expect(await auditedValues(home().user, claim.id, 'status')).toEqual([
      'partly_settled',
      'settled',
    ]);
  });

  it('#2415 TC2 refuses the goods receipt that made the claim, one that came before it, and a draft', async () => {
    const { orderLineId, goodsReceiptId, claim } = await orderWithOpenClaim();
    const last = await declareMore(orderLineId, '20');
    const draft = await saveCount(last, [{ orderLineId, counted: '20' }]);

    for (const receipt of [goodsReceiptId, draft, uuidv7()]) {
      await expect(settle(claim, '1', withGoodsOf(receipt))).rejects.toMatchObject(
        refusal(supplierClaimErrors.receiptCannotSettle, receipt),
      );
    }
    const later = await orderWithOpenClaim({ counted: '45', shorts: claimedShort('5') });
    await expect(settle(later.claim, '1', withGoodsOf(goodsReceiptId))).rejects.toMatchObject(
      refusal(supplierClaimErrors.receiptCannotSettle),
    );
  });

  it('#2415 TC2 refuses a goods receipt of another order line', async () => {
    const { claim } = await orderWithOpenClaim();
    const other = await orderWithOpenClaim({ counted: '40', shorts: claimedShort('10') });

    await expect(settle(claim, '1', withGoodsOf(other.goodsReceiptId))).rejects.toMatchObject(
      refusal(supplierClaimErrors.receiptCannotSettle),
    );
  });

  it('#2415 TC2 refuses more than the goods receipt accepted, over all the claims it settles', async () => {
    const { orderLineId, claim } = await orderWithOpenClaim({
      counted: '45',
      shorts: claimedShort('5'),
      damagedAndClaimed: '5',
    });
    const [first, second] = await storedClaims();
    const replacement = await replacementOf(orderLineId, '6');
    expect([first?.id, second?.id]).toContain(claim.id);

    await settle(first ?? claim, '5', withGoodsOf(replacement));

    await expect(settle(second ?? claim, '2', withGoodsOf(replacement))).rejects.toMatchObject(
      refusal(supplierClaimErrors.receiptSettlesTooMuch, '2 EA to settle, 1 EA left'),
    );
    await settle(second ?? claim, '1', withGoodsOf(replacement));
  });

  it('#2415 TC8 lets two people who settle two claims at once take no more than came', async () => {
    const { orderLineId } = await orderWithOpenClaim({
      counted: '45',
      shorts: claimedShort('5'),
      damagedAndClaimed: '5',
    });
    const claims = await storedClaims();
    const replacement = await replacementOf(orderLineId, '6');

    const settled = await Promise.allSettled(
      claims.map((claim) => settle(claim, '5', withGoodsOf(replacement))),
    );

    expect(settled.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
  });

  it('#2415 TC3 does not settle a claim for goods that were too many with goods', async () => {
    const { orderLineId } = await orderWithOpenClaim();
    const claim = await theClaim();
    const replacement = await replacementOf(orderLineId, '10');
    await markAsExcess();

    await expect(settle(claim, '10', withGoodsOf(replacement))).rejects.toMatchObject(
      refusal(supplierClaimErrors.excessSettledWithGoods),
    );
    await settle(claim, '10', agreed);
    expect((await theClaim()).status).toBe('settled');
  });
});

describe('settling without goods, and withdrawing', () => {
  it('#2415 TC4 settles for a reason and withdraws all that is left', async () => {
    const { claim } = await orderWithOpenClaim();

    await settle(claim, '3', agreed);
    const withdrawn = await withdraw(await theClaim());

    expect(withdrawn.data).toMatchObject({
      status: 'withdrawn',
      openQuantity: { value: '0', unit: 'EA' },
    });
    const { entries } = await readSupplierClaim(readerAtDesk(), claim.id);
    expect(entries).toEqual([
      expect.objectContaining({ kind: 'settled_without_goods', reason: 'Agreed by phone.' }),
      expect.objectContaining({
        kind: 'withdrawn',
        quantity: { value: '7', unit: 'EA' },
        reason: 'Entered by mistake.',
      }),
    ]);
  });

  it('#2415 TC5 refuses a person without the approve permission', async () => {
    const { claim } = await orderWithOpenClaim();

    await expect(settle(claim, '1', { ...agreed, granted: withoutApprove })).rejects.toMatchObject({
      status: 403,
    });
    await expect(withdraw(claim, withoutApprove)).rejects.toMatchObject({ status: 403 });
    expect((await theClaim()).status).toBe('open');
  });

  it('#2415 TC6 refuses more than is open, another unit, an old version and a claim with nothing open', async () => {
    const { claim } = await orderWithOpenClaim();

    await expect(settle(claim, '11', agreed)).rejects.toMatchObject(
      refusal(supplierClaimErrors.settlesMoreThanOpen, '11 EA settled, 10 EA open'),
    );
    await settle(claim, '1', agreed);
    await expect(settle(claim, '1', agreed)).rejects.toMatchObject({ status: 409 });
    await withdraw(await theClaim());
    const withdrawn = await theClaim();
    await expect(settle(withdrawn, '1', agreed)).rejects.toMatchObject(
      refusal(supplierClaimErrors.claimNotOpen, 'withdrawn'),
    );
    await expect(withdraw(withdrawn)).rejects.toMatchObject(
      refusal(supplierClaimErrors.claimNotOpen),
    );
  });
});

describe('reading claims', () => {
  it('#2415 TC7 lists the claims of a branch, newest first, with what a screen shows', async () => {
    const { orderLineId, goodsReceiptId, claim } = await orderWithOpenClaim();
    const later = await orderWithOpenClaim({ counted: '50', damagedAndClaimed: '6' });

    const { rows, nextPageToken } = await readSupplierClaims(readerAtDesk(), {});

    expect(rows.map(({ id }) => id)).toEqual([later.claim.id, claim.id]);
    expect(rows[1]).toMatchObject({
      status: 'open',
      supplier: { id: parties.supplierId, code: 'SUP-1' },
      purchaseOrderLineId: orderLineId,
      purchaseOrderLineNumber: 1,
      item: { code: 'ITEM-1' },
      goodsReceipt: { id: goodsReceiptId, number: expect.any(String) as string },
      closedExpectedReceiptId: null,
      kind: 'short',
      quantity: { value: '10', unit: 'EA' },
      openQuantity: { value: '10', unit: 'EA' },
    });
    expect(nextPageToken).toBeNull();
  });

  it('#2415 TC7 filters by state, supplier and order line, and pages', async () => {
    const { orderLineId, claim } = await orderWithOpenClaim();
    const later = await orderWithOpenClaim();
    await settle(claim, '10', agreed);
    const idsOf = async (query: object) =>
      (await readSupplierClaims(readerAtDesk(), query)).rows.map(({ id }) => id);

    expect(await idsOf({ statuses: 'open,partly_settled' })).toEqual([later.claim.id]);
    expect(await idsOf({ statuses: 'settled' })).toEqual([claim.id]);
    expect(await idsOf({ purchaseOrderLineId: orderLineId })).toEqual([claim.id]);
    expect(await idsOf({ supplierId: uuidv7() })).toEqual([]);
    const first = await readSupplierClaims(readerAtDesk(), { pageSize: 1 });
    expect(first.rows.map(({ id }) => id)).toEqual([later.claim.id]);
    expect(await idsOf({ pageSize: 1, pageToken: first.nextPageToken })).toEqual([claim.id]);
  });

  it('#2415 TC7 shows no claim of another branch', async () => {
    const { claim } = await orderWithOpenClaim();
    const elsewhere = { ...readerAtDesk(), activeBranchId: otherBranch().branch.id };

    expect((await readSupplierClaims(elsewhere, {})).rows).toEqual([]);
    await expect(readSupplierClaim(elsewhere, claim.id)).rejects.toMatchObject({ status: 404 });
  });

  it('#2415 TC7 names the goods receipts that came after the claim, with what each has left', async () => {
    const { orderLineId, claim } = await orderWithOpenClaim();
    const small = await replacementOf(orderLineId, '4');
    const large = await receive(await declareMore(orderLineId, '20'), {
      orderLineId,
      counted: '20',
      damaged: '1',
    });
    await settle(claim, '4', withGoodsOf(small));
    await settle(await theClaim(), '2', withGoodsOf(large));

    const { replacementReceipts } = await readSupplierClaim(readerAtDesk(), claim.id);

    expect(replacementReceipts).toEqual([
      expect.objectContaining({
        goodsReceipt: { id: large, number: expect.any(String) as string },
        availableQuantity: { value: '17', unit: 'EA' },
      }),
    ]);
  });
});
