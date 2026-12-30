import { AuthError, AuthErrorCode } from '@loomtiq/auth';
import {
  supplierClaimDetailSchema,
  supplierClaimListQuerySchema,
  supplierClaimPageSchema,
  type SupplierClaim,
  type SupplierClaimDetail,
  type SupplierClaimPage,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { compareDecimal, subtractDecimal } from '@loomtiq/decimal';
import {
  findClaimEntries,
  findClaimWithSource,
  findLaterReceipts,
  pageClaims,
  sumSettledByReceipt,
  type ClaimWithSource,
} from '../infra/claim-queries';
import type { ClaimRecord } from '../infra/claim-repository';
import { findOrderLineHeads } from '../infra/read-queries';
import { notFound } from './errors';
import {
  decodeCursor,
  encodeCursor,
  named,
  parseQuery,
  quantityOf,
  readInScope,
  type PurchasingReadCaller,
} from './read-support';

function activeBranchOf(caller: PurchasingReadCaller): string {
  if (!caller.activeBranchId) {
    throw new AuthError(AuthErrorCode.outsideScope, 'Choose a branch before you read its claims.');
  }
  return caller.activeBranchId;
}

/** The claims as a screen shows them, with one read for all their order lines, items and suppliers. */
async function claimRows(
  caller: PurchasingReadCaller,
  tx: AppDatabase,
  found: readonly ClaimWithSource[],
): Promise<SupplierClaim[]> {
  const heads = await findOrderLineHeads(
    tx,
    found.map(({ claim }) => claim.purchaseOrderLineId),
  );
  const items = await caller.ports.lookupItems(
    tx,
    heads.map(({ itemId }) => itemId),
  );
  const suppliers = await caller.ports.lookupSuppliers(
    tx,
    found.map(({ claim }) => claim.supplierId),
  );
  return found.map(({ claim, goodsReceiptNumber, closedExpectedReceiptId }) => {
    const { goodsReceiptId, unit } = claim;
    const head = heads.find(({ id }) => id === claim.purchaseOrderLineId);
    if (!head) {
      throw new Error(
        `Claim ${claim.id} names order line ${claim.purchaseOrderLineId}, not found.`,
      );
    }
    return {
      id: claim.id,
      version: claim.version,
      status: claim.status as SupplierClaim['status'],
      supplier: named(suppliers, claim.supplierId),
      purchaseOrder: { id: head.orderId, number: head.orderNumber },
      purchaseOrderLineId: head.id,
      purchaseOrderLineNumber: head.lineNumber,
      item: named(items, head.itemId),
      goodsReceipt:
        goodsReceiptId === null ? null : { id: goodsReceiptId, number: goodsReceiptNumber },
      closedExpectedReceiptId,
      kind: claim.kind as SupplierClaim['kind'],
      quantity: quantityOf(claim.quantityValue, unit),
      openQuantity: quantityOf(claim.openValue, unit),
      reasonCode: claim.reasonCode,
      note: claim.note,
      claimedOn: claim.claimedOn,
    };
  });
}

/** The claims of the active branch, newest first. */
export async function readSupplierClaims(
  caller: PurchasingReadCaller,
  query: unknown,
): Promise<SupplierClaimPage> {
  const { pageSize, pageToken, ...filter } = parseQuery(supplierClaimListQuerySchema, query);
  const afterId = decodeCursor(pageToken);
  const branchId = activeBranchOf(caller);
  return readInScope(caller, async (tx) => {
    const found = await pageClaims(tx, { ...filter, branchId, afterId, limit: pageSize + 1 });
    const page = found.slice(0, pageSize);
    return supplierClaimPageSchema.parse({
      rows: await claimRows(caller, tx, page),
      nextPageToken: found.length > pageSize ? encodeCursor(page.at(-1)?.claim.id ?? '') : null,
    });
  });
}

async function replacementReceiptsOf(tx: AppDatabase, claim: ClaimRecord) {
  const receipts = await findLaterReceipts(tx, claim);
  const settled = await sumSettledByReceipt(tx, {
    goodsReceiptIds: receipts.map(({ id }) => id),
    purchaseOrderLineId: claim.purchaseOrderLineId,
  });
  return receipts
    .map(({ id, number, confirmedOn, accepted }) => ({
      goodsReceipt: { id, number },
      confirmedOn,
      available: subtractDecimal(accepted, settled.get(id) ?? '0'),
    }))
    .filter(({ available }) => compareDecimal(available, '0') > 0)
    .map(({ available, ...receipt }) => ({
      ...receipt,
      availableQuantity: quantityOf(available, claim.unit),
    }));
}

/** One claim with its history, and the goods receipts that can settle it. */
export async function readSupplierClaim(
  caller: PurchasingReadCaller,
  claimId: string,
): Promise<SupplierClaimDetail> {
  const branchId = activeBranchOf(caller);
  return readInScope(caller, async (tx) => {
    const found = await findClaimWithSource(tx, { id: claimId, branchId });
    if (!found) {
      throw notFound('Claim', claimId);
    }
    const [row] = await claimRows(caller, tx, [found]);
    const entries = await findClaimEntries(tx, claimId);
    return supplierClaimDetailSchema.parse({
      ...row,
      entries: entries.map(({ entry, goodsReceiptNumber }) => ({
        id: entry.id,
        kind: entry.kind,
        quantity: quantityOf(entry.quantityValue, found.claim.unit),
        goodsReceipt:
          entry.goodsReceiptId === null
            ? null
            : { id: entry.goodsReceiptId, number: goodsReceiptNumber },
        reason: entry.reason,
        by: { id: entry.createdBy, name: entry.enteredByName },
        at: entry.createdAt.toISOString(),
      })),
      replacementReceipts: await replacementReceiptsOf(tx, found.claim),
    });
  });
}
