import { uuidv7 } from '@loomtiq/db';
import { findExpectedReceiptForUpdate } from '../../infra/expected-receipt-repository';
import { findDeclaredLinesOf } from '../../infra/line-progress-facts';
import { home, readAs } from './command-fixture';
import { insertExpectedReceiptWithLines, insertPart } from './parts-fixture';
import { confirmCount, declareDelivery, parties, saveCount } from './parts-desk';

/** The one reason these specs' edition gives for closing a rest. */
export const REST_REASON = {
  code: 'supplier_will_not_deliver',
  label: 'The supplier will not deliver the rest',
};

/** A delivery of 86 pieces with one part that kept some open, counted and confirmed by the home user. */
export async function partlyReceived(counted: string, keptOpen: string) {
  const delivery = await declareDelivery(['86']);
  const [orderLineId = ''] = delivery.orderLineIds;
  const goodsReceiptId = await saveCount(delivery.expectedReceiptId, [
    { orderLineId, counted, shorts: [{ quantity: keptOpen, disposition: 'keep_open' }] },
  ]);
  await confirmCount(goodsReceiptId);
  return { ...delivery, orderLineId };
}

/** A delivery confirmed before parts were kept: a confirmed goods receipt and no progress. */
export function confirmedBeforeParts(): Promise<string> {
  const { tenant, branch, user } = home();
  const writer = { tenant, branchId: branch.id };
  return readAs(user, async (tx) => {
    const expected = await insertExpectedReceiptWithLines(tx, writer, {
      supplierId: parties.supplierId,
      itemId: parties.itemId,
      declared: ['86'],
    });
    await insertPart(tx, writer, {
      expected,
      lines: [{ line: expected.lines[0], counted: '82' }],
    });
    return expected.id;
  });
}

/** The version and first line of an expected receipt, as a client reads them before it closes the rest. */
export function readForClosing(id: string) {
  return readAs(home().user, async (tx) => {
    const receipt = await findExpectedReceiptForUpdate(tx, id);
    const [firstLine] = await findDeclaredLinesOf(tx, id);
    if (!receipt || !firstLine) {
      throw new Error(`expected receipt ${id} is not stored with a line`);
    }
    return { version: receipt.version, firstLineId: firstLine.id };
  });
}

/** A closing of the first line. */
export async function closingOf(expectedReceiptId: string, quantity: string, overrides = {}) {
  const { version, firstLineId } = await readForClosing(expectedReceiptId);
  return {
    commandId: uuidv7(),
    expectedReceiptId,
    expectedVersion: version,
    lines: [
      {
        expectedReceiptLineId: firstLineId,
        quantity: { value: quantity, unit: 'EA' },
        decision: 'claim' as const,
        reasonCode: REST_REASON.code,
        note: 'Agreed by telephone',
      },
    ],
    ...overrides,
  };
}

export type ClosingBody = Awaited<ReturnType<typeof closingOf>>;
