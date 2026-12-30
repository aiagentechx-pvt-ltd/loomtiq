import { asc } from 'drizzle-orm';
import type { SettleSupplierClaimInput } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import type { SeededUser } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import { settleSupplierClaimCommand } from '../../index';
import { supplierClaim } from '../../infra/claim-schema';
import { ALL_KEYS, callerWith, home, readAs } from './command-fixture';
import {
  approver,
  confirmCount,
  declareDelivery,
  declareMore,
  hostOptions,
  saveCount,
  type CountedLine,
} from './parts-desk';

/** A shortage of this much that the supplier is asked for. */
export const claimedShort = (quantity: string) => [{ quantity, disposition: 'claim' as const }];

/** Every stored claim, oldest first. */
export function storedClaims() {
  return readAs(home().user, (tx) =>
    tx.select().from(supplierClaim).orderBy(asc(supplierClaim.id)),
  );
}

/** Counts a delivery and has a second person confirm it. */
export async function receive(expectedReceiptId: string, line: CountedLine): Promise<string> {
  const goodsReceiptId = await saveCount(expectedReceiptId, [line]);
  await confirmCount(goodsReceiptId, { user: approver() });
  return goodsReceiptId;
}

/** An order of 100 whose first delivery of 50 brings 40 and claims 10, unless told otherwise. */
export async function orderWithOpenClaim(
  line: Omit<CountedLine, 'orderLineId'> = { counted: '40', shorts: claimedShort('10') },
) {
  const { expectedReceiptId, orderLineIds } = await declareDelivery(['50'], ['100']);
  const [orderLineId = ''] = orderLineIds;
  const goodsReceiptId = await receive(expectedReceiptId, { orderLineId, ...line });
  const claim = (await storedClaims()).at(-1);
  if (!claim) {
    throw new Error('the first delivery claimed nothing');
  }
  return { orderLineId, goodsReceiptId, claim };
}

/** A later delivery of this much of the order line, all of it good. */
export async function replacementOf(orderLineId: string, counted: string): Promise<string> {
  return receive(await declareMore(orderLineId, counted), { orderLineId, counted });
}

interface Settling {
  settlement: SettleSupplierClaimInput['settlement'];
  user?: SeededUser;
  granted?: readonly string[];
}

/** Settles `quantity` pieces of a claim, at the version given. */
export async function settle(
  claim: { id: string; version: number },
  quantity: string,
  { settlement, user = home().user, granted = ALL_KEYS }: Settling,
) {
  return executeCommand(
    await callerWith(user, granted),
    settleSupplierClaimCommand(hostOptions({ granted })),
    {
      commandId: uuidv7(),
      claimId: claim.id,
      expectedVersion: claim.version,
      quantity: { value: quantity, unit: 'EA' },
      settlement,
    },
  );
}

export const withGoodsOf = (goodsReceiptId: string) => ({
  settlement: { kind: 'settled_with_goods' as const, goodsReceiptId },
});
export const agreed = {
  settlement: { kind: 'settled_without_goods' as const, reason: 'Agreed by phone.' },
};
