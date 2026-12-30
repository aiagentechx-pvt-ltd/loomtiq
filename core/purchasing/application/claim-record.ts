import type { AppDatabase } from '@loomtiq/db';
import type { AuditedRow, WriteStamp } from '@loomtiq/write';
import { insertClaims, type ClaimRecord, type NewClaim } from '../infra/claim-repository';
import type { ExpectedReceiptRecord } from '../infra/expected-receipt-repository';
import type { GoodsReceiptRecord } from '../infra/goods-receipt-repository';
import type { ClosureRecord } from '../infra/line-closure-repository';
import { findDeclaredLinesOf } from '../infra/line-progress-facts';
import type { AcceptedLine } from './accepted-lines';

const CLAIM = 'claim';

function claimAudit(claim: ClaimRecord): AuditedRow {
  return {
    entity: 'supplier_claim',
    entityId: claim.id,
    action: 'insert',
    branchId: claim.branchId,
    fields: [
      { field: 'supplier_id', after: claim.supplierId },
      { field: 'purchase_order_line_id', after: claim.purchaseOrderLineId },
      { field: 'goods_receipt_id', after: claim.goodsReceiptId },
      { field: 'expected_receipt_line_closure_id', after: claim.expectedReceiptLineClosureId },
      { field: 'kind', after: claim.kind },
      { field: 'quantity_value', after: claim.quantityValue },
      { field: 'unit', after: claim.unit },
      { field: 'reason_code', after: claim.reasonCode },
      { field: 'claimed_on', after: claim.claimedOn },
    ],
  };
}

async function recordClaims(
  tx: AppDatabase,
  made: Parameters<typeof insertClaims>[1],
): Promise<AuditedRow[]> {
  return made.claims.length === 0 ? [] : (await insertClaims(tx, made)).map(claimAudit);
}

/** One claim for each discrepancy of the confirmed goods receipt that was decided as claim. */
export function recordClaimsOfReceipt(
  tx: AppDatabase,
  confirmed: {
    receipt: GoodsReceiptRecord;
    lines: readonly AcceptedLine[];
    /** The branch's business date. */
    claimedOn: string;
    stamp: WriteStamp;
  },
): Promise<AuditedRow[]> {
  const { receipt, lines, claimedOn, stamp } = confirmed;
  const claims = lines.flatMap(({ line, discrepancies }) =>
    discrepancies
      .filter(({ disposition }) => disposition === CLAIM)
      .map((entry): NewClaim => ({
        purchaseOrderLineId: line.purchaseOrderLineId,
        source: { goodsReceiptId: receipt.id, goodsReceiptDiscrepancyId: entry.id },
        kind: entry.kind,
        quantityValue: entry.quantityValue,
        unit: line.unit,
        reasonCode: entry.reasonCode,
        note: entry.note,
      })),
  );
  return recordClaims(tx, { document: receipt, claims, claimedOn, stamp });
}

/** One claim for each line of a closed rest that was decided as claim: those goods never came. */
export async function recordClaimsOfClosures(
  tx: AppDatabase,
  closed: {
    expectedReceipt: ExpectedReceiptRecord;
    closures: readonly ClosureRecord[];
    /** The branch's business date. */
    claimedOn: string;
    stamp: WriteStamp;
  },
): Promise<AuditedRow[]> {
  const { expectedReceipt, closures, claimedOn, stamp } = closed;
  const declared = await findDeclaredLinesOf(tx, expectedReceipt.id);
  const orderLines = new Map(declared.map((line) => [line.id, line.purchaseOrderLineId]));
  const claims = closures
    .filter(({ decision }) => decision === CLAIM)
    .map((closure): NewClaim => {
      const purchaseOrderLineId = orderLines.get(closure.expectedReceiptLineId);
      if (purchaseOrderLineId === undefined) {
        throw new Error(`Line closure ${closure.id} names no order line.`);
      }
      return {
        purchaseOrderLineId,
        source: { expectedReceiptLineClosureId: closure.id },
        kind: 'short',
        quantityValue: closure.quantityValue,
        unit: closure.unit,
        reasonCode: closure.reasonCode,
        note: closure.note,
      };
    });
  return recordClaims(tx, { document: expectedReceipt, claims, claimedOn, stamp });
}
