import { asc, eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import type { SeededUser } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import { closeExpectedReceiptRestCommand } from '../../index';
import { supplierClaim } from '../../infra/claim-schema';
import { findOpenDraftId } from '../../infra/goods-receipt-repository';
import {
  ALL_KEYS,
  auditedValues,
  callerWith,
  createSeries,
  database,
  home,
  HOST_BUSINESS_DATE,
  readAs,
} from './command-fixture';
import {
  approver,
  confirmCount,
  declareDelivery,
  declareMore,
  hostOptions,
  parties,
  saveCount,
  type CountedLine,
} from './parts-desk';
import { closingOf, partlyReceived, REST_REASON } from './rest-fixture';

const claims = () =>
  readAs(home().user, (tx) => tx.select().from(supplierClaim).orderBy(asc(supplierClaim.id)));

/** Counts a delivery and has a second person confirm it. */
async function receive(
  expectedReceiptId: string,
  line: CountedLine,
  commandId = uuidv7(),
): Promise<string> {
  const goodsReceiptId = await saveCount(expectedReceiptId, [line]);
  await confirmCount(goodsReceiptId, { user: approver(), commandId });
  return goodsReceiptId;
}

const claimed = (quantity: string) => [{ quantity, disposition: 'claim' as const }];

/** An order of 100 whose first delivery of 50 brings 40 and claims 10. */
async function orderWithOpenClaim(line: Omit<CountedLine, 'orderLineId'> | null = null) {
  const { expectedReceiptId, orderLineIds } = await declareDelivery(['50'], ['100']);
  const [orderLineId = ''] = orderLineIds;
  const counted = line ?? { counted: '40', shorts: claimed('10') };
  const goodsReceiptId = await receive(expectedReceiptId, { orderLineId, ...counted });
  return { orderLineId, goodsReceiptId };
}

function settleAll(): Promise<unknown> {
  return readAs(home().user, (tx) =>
    tx.update(supplierClaim).set({ openValue: '0', status: 'settled' }),
  );
}

/** Someone who counted and confirmed nothing in these specs. */
function whoLeftNothingOpen(): SeededUser {
  const user = home().tenant.users.branch[0];
  if (!user) {
    throw new Error('the fixture needs a branch user');
  }
  return user;
}

async function closeRest(
  expectedReceiptId: string,
  quantity: string,
  decision: 'accept' | 'claim',
) {
  const body = await closingOf(expectedReceiptId, quantity);
  const options = hostOptions();
  return executeCommand(
    await callerWith(whoLeftNothingOpen(), ALL_KEYS),
    closeExpectedReceiptRestCommand({
      ...options,
      ports: { ...options.ports, restClosureReasons: () => [REST_REASON] },
    }),
    { ...body, lines: body.lines.map((line) => ({ ...line, decision })) },
  );
}

const refusedFor = (field: string, ...texts: string[]) => ({
  fields: [{ field, message: expect.stringMatching(texts.join('.*')) as string }],
});

beforeEach(async () => {
  await database.reset();
  await createSeries(home());
});

describe('claims made by a confirm', () => {
  it('#2414 TC1 makes one open claim for each discrepancy decided as claim', async () => {
    const { orderLineId, goodsReceiptId } = await orderWithOpenClaim({
      counted: '45',
      shorts: [{ quantity: '2', disposition: 'accept' }, ...claimed('3')],
      damaged: '1',
      damagedAndClaimed: '4',
    });

    const made = await claims();

    const common = {
      supplierId: parties.supplierId,
      purchaseOrderLineId: orderLineId,
      goodsReceiptId,
      expectedReceiptLineClosureId: null,
      unit: 'EA',
      reasonCode: 'count',
      status: 'open',
      claimedOn: HOST_BUSINESS_DATE,
      createdBy: approver().id,
    };
    expect(made).toHaveLength(2);
    expect(made).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          ...common,
          kind: 'short',
          quantityValue: '3.000000',
          openValue: '3.000000',
        }),
        expect.objectContaining({ ...common, kind: 'damaged', quantityValue: '4.000000' }),
      ]),
    );
    const short = made.find(({ kind }) => kind === 'short');
    expect(await auditedValues(home().user, short?.id ?? '', 'kind')).toEqual(['short']);
  });

  it('#2414 TC8 leaves no claim when the confirm is refused, and makes none twice on a retry', async () => {
    const { expectedReceiptId, orderLineIds } = await declareDelivery(['50']);
    const [orderLineId = ''] = orderLineIds;
    const goodsReceiptId = await saveCount(expectedReceiptId, [
      { orderLineId, counted: '40', shorts: claimed('10') },
    ]);

    await expect(confirmCount(goodsReceiptId)).rejects.toThrow();
    expect(await claims()).toEqual([]);

    const commandId = uuidv7();
    await confirmCount(goodsReceiptId, { user: approver(), commandId });
    await confirmCount(goodsReceiptId, { user: approver(), commandId });
    expect(await claims()).toHaveLength(1);
  });
});

describe('what earlier claims leave to claim', () => {
  it('#2414 TC3 refuses to claim the same goods again and names what is still open', async () => {
    const { orderLineId } = await orderWithOpenClaim();
    const last = await declareMore(orderLineId, '60');

    await expect(
      receive(last, { orderLineId, counted: '50', shorts: claimed('10') }),
    ).rejects.toMatchObject(
      refusedFor('lines.0.discrepancies', 'at most 0 EA possible', 'still open for 10 EA'),
    );
    expect(await claims()).toHaveLength(1);
  });

  it('#2414 TC3 lets the goods missing beside the earlier claim be claimed', async () => {
    const { orderLineId } = await orderWithOpenClaim();
    const last = await declareMore(orderLineId, '60');

    await receive(last, {
      orderLineId,
      counted: '45',
      shorts: [...claimed('5'), { quantity: '10', disposition: 'accept' }],
    });

    expect((await claims()).map(({ quantityValue }) => quantityValue)).toEqual([
      '10.000000',
      '5.000000',
    ]);
  });

  it('#2414 TC4 lets goods be claimed after the replacement settled the first claim', async () => {
    const { orderLineId } = await orderWithOpenClaim();
    await receive(await declareMore(orderLineId, '10'), { orderLineId, counted: '10' });
    const last = await declareMore(orderLineId, '50');
    const short = { orderLineId, counted: '45', shorts: claimed('5') };

    await expect(receive(last, short)).rejects.toThrow();
    await settleAll();
    const draft = await readAs(home().user, (tx) => findOpenDraftId(tx, last));
    await confirmCount(draft ?? '', { user: approver() });

    expect((await claims()).map(({ status }) => status)).toEqual(['settled', 'open']);
  });

  it('#2414 TC5 counts an earlier claim for damaged goods', async () => {
    const { orderLineId } = await orderWithOpenClaim({ counted: '50', damagedAndClaimed: '10' });
    const last = await declareMore(orderLineId, '60');

    await expect(
      receive(last, { orderLineId, counted: '50', shorts: claimed('10') }),
    ).rejects.toMatchObject(refusedFor('lines.0.discrepancies', 'still open for 10 EA'));
  });

  it('#2414 TC5 does not count an earlier claim for goods that were too many', async () => {
    const { orderLineId } = await orderWithOpenClaim();
    await readAs(home().user, (tx) =>
      tx
        .update(supplierClaim)
        .set({ kind: 'excess' })
        .where(eq(supplierClaim.purchaseOrderLineId, orderLineId)),
    );
    const last = await declareMore(orderLineId, '60');

    await receive(last, { orderLineId, counted: '50', shorts: claimed('10') });

    expect(await claims()).toHaveLength(2);
  });

  it('#2414 TC7 lets damaged and wrong goods be claimed beside earlier claims', async () => {
    const { orderLineId } = await orderWithOpenClaim();
    const last = await declareMore(orderLineId, '60');

    await receive(last, {
      orderLineId,
      counted: '60',
      damagedAndClaimed: '6',
      wrongAndClaimed: '4',
    });

    expect((await claims()).map(({ kind }) => kind).sort()).toEqual([
      'damaged',
      'short',
      'wrong_item',
    ]);
  });
});

describe('claims made by closing a rest', () => {
  it('#2414 TC2 makes one open claim of the goods that will not come', async () => {
    const { expectedReceiptId, orderLineId } = await partlyReceived('80', '6');

    await closeRest(expectedReceiptId, '6', 'claim');

    expect(await claims()).toEqual([
      expect.objectContaining({
        supplierId: parties.supplierId,
        purchaseOrderLineId: orderLineId,
        goodsReceiptId: null,
        goodsReceiptDiscrepancyId: null,
        expectedReceiptLineClosureId: expect.any(String) as string,
        kind: 'short',
        quantityValue: '6.000000',
        reasonCode: REST_REASON.code,
        claimedOn: HOST_BUSINESS_DATE,
      }),
    ]);
  });

  it('#2414 TC2 makes no claim of a rest that is accepted', async () => {
    const { expectedReceiptId } = await partlyReceived('80', '6');

    await closeRest(expectedReceiptId, '6', 'accept');

    expect(await claims()).toEqual([]);
  });

  it('#2414 TC6 refuses to claim a rest that an earlier claim asks for, and lets it be accepted', async () => {
    const { orderLineId } = await orderWithOpenClaim();
    const last = await declareMore(orderLineId, '60');
    await receive(last, {
      orderLineId,
      counted: '50',
      shorts: [{ quantity: '10', disposition: 'keep_open' }],
    });

    await expect(closeRest(last, '10', 'claim')).rejects.toMatchObject(
      refusedFor('lines.0.decision', 'at most 0 EA possible', 'still open for 10 EA'),
    );
    await closeRest(last, '10', 'accept');
    expect(await claims()).toHaveLength(1);
  });
});
