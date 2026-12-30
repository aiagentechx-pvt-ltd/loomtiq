import { z } from 'zod';
import { commandId, commandIdEnvelope, positiveQuantity } from './inventory-commands';
import { pageSize, pageToken, quantitySchema } from './inventory-read';
import { reason } from './purchasing-commands';
import { discrepancyKinds } from './purchasing-goods-receipt-read';
import { version } from './purchasing-read';
import { date, id, namedRef, person } from './purchasing-refs';

/** `open` and `partly_settled` still ask something of the supplier. */
export const supplierClaimStatuses = ['open', 'partly_settled', 'settled', 'withdrawn'] as const;
export const openSupplierClaimStatuses = ['open', 'partly_settled'] as const;

/** The two ways a claim is settled. */
export const settledWithGoods = 'settled_with_goods';
export const settledWithoutGoods = 'settled_without_goods';
/** What an entry in the history of a claim records. */
export const supplierClaimEntryKinds = [
  settledWithGoods,
  settledWithoutGoods,
  'withdrawn',
] as const;

const documentRef = z.object({ id, number: z.string().nullable() });

export const supplierClaimSchema = z.object({
  id,
  version,
  status: z.enum(supplierClaimStatuses),
  supplier: namedRef,
  purchaseOrder: documentRef,
  purchaseOrderLineId: id,
  purchaseOrderLineNumber: z.number().int().min(1),
  item: namedRef,
  /** The goods receipt whose discrepancy was claimed; null when a closed rest was claimed. */
  goodsReceipt: documentRef.nullable(),
  /** The expected receipt whose rest was closed and claimed; null when a discrepancy was claimed. */
  closedExpectedReceiptId: id.nullable(),
  kind: z.enum(discrepancyKinds),
  quantity: quantitySchema,
  /** What is neither settled nor withdrawn yet. */
  openQuantity: quantitySchema,
  reasonCode: z.string(),
  note: z.string().nullable(),
  /** The branch's business date of the confirm or of the closing. */
  claimedOn: date,
});

export const supplierClaimEntrySchema = z.object({
  id,
  kind: z.enum(supplierClaimEntryKinds),
  quantity: quantitySchema,
  /** The goods receipt that brought the replacement, for a claim settled with goods. */
  goodsReceipt: documentRef.nullable(),
  /** Why, for a claim settled without goods or withdrawn. */
  reason: z.string().nullable(),
  by: person,
  at: z.iso.datetime(),
});

export const supplierClaimDetailSchema = z.object({
  ...supplierClaimSchema.shape,
  /** Oldest first. */
  entries: z.array(supplierClaimEntrySchema),
  /** The goods receipts of the order line that were confirmed after the claim was made, newest first. */
  replacementReceipts: z.array(
    z.object({
      goodsReceipt: documentRef,
      confirmedOn: date.nullable(),
      /** What it accepted of the order line and has not settled a claim with yet. */
      availableQuantity: quantitySchema,
    }),
  ),
});

/** `open,partly_settled` in a query string, or an array. */
const statusFilter = z.preprocess(
  (value) => (typeof value === 'string' ? value.split(',') : value),
  z.array(z.enum(supplierClaimStatuses)).min(1).max(supplierClaimStatuses.length).optional(),
);

export const supplierClaimListQuerySchema = z.object({
  statuses: statusFilter,
  supplierId: id.optional(),
  purchaseOrderLineId: id.optional(),
  pageSize,
  pageToken: pageToken.optional(),
});

/** Newest first. */
export const supplierClaimPageSchema = z.object({
  rows: z.array(supplierClaimSchema),
  nextPageToken: z.string().nullable(),
});

/** Settles some or all of what is still open. A person says how: nothing is settled by guessing. */
export const settleSupplierClaimSchema = z.object({
  ...commandIdEnvelope,
  claimId: id,
  expectedVersion: version,
  quantity: positiveQuantity,
  settlement: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal(settledWithGoods), goodsReceiptId: id }),
    z.object({ kind: z.literal(settledWithoutGoods), reason }),
  ]),
});

/** Withdraws all that is still open. */
export const withdrawSupplierClaimSchema = z.object({
  ...commandIdEnvelope,
  claimId: id,
  expectedVersion: version,
  reason,
});

export const supplierClaimResultSchema = z.object({
  commandId,
  claimId: id,
  version,
  status: z.enum(supplierClaimStatuses),
  openQuantity: quantitySchema,
});

export const supplierClaimPaths = {
  claims: '/v1/purchasing/supplier-claims',
  claim: '/v1/purchasing/supplier-claims/{claimId}',
  settle: '/v1/purchasing/supplier-claims/{claimId}/settle',
  withdraw: '/v1/purchasing/supplier-claims/{claimId}/withdraw',
} as const;

export const supplierClaimErrors = {
  claimNotOpen: {
    code: 'supplier_claim_not_open',
    message: 'Nothing of this claim is open any more.',
  },
  settlesMoreThanOpen: {
    code: 'supplier_claim_settles_more_than_open',
    message: 'More would be settled than is still open of this claim.',
  },
  excessSettledWithGoods: {
    code: 'supplier_claim_excess_with_goods',
    message: 'A claim for goods that were too many is not settled with goods.',
  },
  receiptCannotSettle: {
    code: 'supplier_claim_receipt_cannot_settle',
    message:
      'Only a goods receipt that was confirmed after this claim was made, with goods of the same order line, can settle it.',
  },
  receiptSettlesTooMuch: {
    code: 'supplier_claim_receipt_settles_too_much',
    message:
      'The goods receipt would settle more than it accepted of this order line, with the claims it settles already.',
  },
} as const;

export type SupplierClaimStatus = (typeof supplierClaimStatuses)[number];
export type SupplierClaimEntryKind = (typeof supplierClaimEntryKinds)[number];
export type SupplierClaim = z.infer<typeof supplierClaimSchema>;
export type SupplierClaimEntry = z.infer<typeof supplierClaimEntrySchema>;
export type SupplierClaimDetail = z.infer<typeof supplierClaimDetailSchema>;
export type SupplierClaimListQuery = z.infer<typeof supplierClaimListQuerySchema>;
export type SupplierClaimPage = z.infer<typeof supplierClaimPageSchema>;
export type SettleSupplierClaimInput = z.infer<typeof settleSupplierClaimSchema>;
export type WithdrawSupplierClaimInput = z.infer<typeof withdrawSupplierClaimSchema>;
export type SupplierClaimResult = z.infer<typeof supplierClaimResultSchema>;
