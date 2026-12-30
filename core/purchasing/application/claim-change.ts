import { settledWithGoods, supplierClaimErrors, type Quantity } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { compareDecimal, subtractDecimal } from '@loomtiq/decimal';
import type { AuditedRow, WriteStamp } from '@loomtiq/write';
import { claimAfter, type ClaimBalance } from '../domain/supplier-claim';
import { findLaterReceipts, sumSettledByReceipt } from '../infra/claim-queries';
import {
  lockClaim,
  storeClaimChange,
  type ClaimRecord,
  type NewClaimEntry,
} from '../infra/claim-repository';
import { invalid, notFound, refuseWith, versionConflict } from './errors';

const EXCESS = 'excess';

/** The claim a person read, held until the end of the command, when something of it is still open. */
export async function holdOpenClaim(
  tx: AppDatabase,
  read: { claimId: string; expectedVersion: number; branchId: string },
): Promise<ClaimRecord> {
  const claim = await lockClaim(tx, read.claimId);
  if (!claim || claim.branchId !== read.branchId) {
    throw notFound('Claim', read.claimId);
  }
  if (claim.version !== read.expectedVersion) {
    throw versionConflict(claim);
  }
  if (compareDecimal(claim.openValue, '0') === 0) {
    refuseWith(supplierClaimErrors.claimNotOpen, 'claimId', claim.status);
  }
  return claim;
}

/** Refuses a quantity in another unit than the claim's, or more than is still open of it. */
export function assertFitsOpen(claim: ClaimRecord, quantity: Quantity, field: string): void {
  if (quantity.unit !== claim.unit) {
    throw invalid(
      `${field}.unit`,
      `The claim is in ${claim.unit}. This quantity is in ${quantity.unit}.`,
    );
  }
  if (compareDecimal(quantity.value, claim.openValue) > 0) {
    const open = subtractDecimal(claim.openValue, '0');
    refuseWith(
      supplierClaimErrors.settlesMoreThanOpen,
      field,
      `${quantity.value} ${quantity.unit} settled, ${open} ${claim.unit} open`,
    );
  }
}

/** Nothing is owed for goods that were too many, so no goods settle such a claim. */
export function assertGoodsAreOwed(claim: ClaimRecord, field: string): void {
  if (claim.kind === EXCESS) {
    refuseWith(supplierClaimErrors.excessSettledWithGoods, field);
  }
}

/**
 * Refuses a goods receipt that cannot have brought the replacement: not confirmed after the claim was
 * made, without goods of the order line, or with fewer than it would settle over all its claims. The
 * caller holds the goods receipt, so two claims cannot both take the same goods.
 */
export async function assertReceiptBrought(
  tx: AppDatabase,
  claim: ClaimRecord,
  settlement: { goodsReceiptId: string; quantity: string },
): Promise<void> {
  const { goodsReceiptId, quantity } = settlement;
  const field = 'settlement.goodsReceiptId';
  const receipt = (await findLaterReceipts(tx, claim)).find(({ id }) => id === goodsReceiptId);
  if (!receipt || compareDecimal(receipt.accepted, '0') === 0) {
    return refuseWith(supplierClaimErrors.receiptCannotSettle, field, goodsReceiptId);
  }
  const { purchaseOrderLineId, unit } = claim;
  const settled = await sumSettledByReceipt(tx, {
    goodsReceiptIds: [goodsReceiptId],
    purchaseOrderLineId,
  });
  const available = subtractDecimal(receipt.accepted, settled.get(goodsReceiptId) ?? '0');
  if (compareDecimal(quantity, available) > 0) {
    refuseWith(
      supplierClaimErrors.receiptSettlesTooMuch,
      field,
      `goods receipt ${receipt.number ?? goodsReceiptId}: ${quantity} ${unit} to settle, ${available} ${unit} left`,
    );
  }
}

/** Settles or withdraws a part of a held claim whose checks have passed. */
export async function takeOffClaim(
  tx: AppDatabase,
  claim: ClaimRecord,
  taken: { entry: NewClaimEntry; stamp: WriteStamp },
): Promise<{ left: ClaimBalance; auditedRow: AuditedRow }> {
  const { entry, stamp } = taken;
  const left = claimAfter(claim.openValue, { kind: entry.kind, quantity: entry.quantityValue });
  await storeClaimChange(tx, { claim, left, entry, stamp });
  return {
    left,
    auditedRow: {
      entity: 'supplier_claim',
      entityId: claim.id,
      action: 'update',
      branchId: claim.branchId,
      fields: [
        { field: 'status', before: claim.status, after: left.status },
        { field: 'open_value', before: claim.openValue, after: left.open },
        ...(entry.kind === settledWithGoods
          ? [{ field: 'goods_receipt_id', after: entry.goodsReceiptId }]
          : [{ field: 'reason', after: entry.reason }]),
      ],
    },
  };
}
