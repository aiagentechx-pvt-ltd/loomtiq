import { uuidv7 } from '@loomtiq/db';
import { findExpectedReceiptForUpdate } from '../../infra/expected-receipt-repository';
import { findDeclaredLinesOf } from '../../infra/line-progress-facts';
import { home, readAs } from './command-fixture';
import { confirmCount, declareDelivery, saveCount } from './parts-desk';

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
