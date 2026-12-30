import { uuidv7, type AppDatabase } from '@loomtiq/db';
import {
  goodsReceiptClaimReplacement,
  supplierClaim,
  supplierClaimEntry,
} from '../../infra/claim-schema';
import { insertDocumentChain, stamp, type DocumentChain, type Writer } from './purchasing-fixtures';

type ClaimOverrides = Partial<typeof supplierClaim.$inferInsert>;

/** A claim of 10 short goods on the discrepancy of these documents, with nothing settled yet. */
export async function insertClaimOf(
  tx: AppDatabase,
  writer: Writer,
  claim: {
    of: Pick<DocumentChain, 'orderLineId' | 'receiptId' | 'discrepancyId'>;
    overrides?: ClaimOverrides;
  },
): Promise<string> {
  const id = uuidv7();
  await tx.insert(supplierClaim).values({
    ...stamp(writer),
    id,
    supplierId: uuidv7(),
    purchaseOrderLineId: claim.of.orderLineId,
    goodsReceiptId: claim.of.receiptId,
    goodsReceiptDiscrepancyId: claim.of.discrepancyId,
    kind: 'short',
    quantityValue: '10',
    openValue: '10',
    unit: 'EA',
    reasonCode: 'count_short',
    status: 'open',
    claimedOn: '2026-12-02',
    ...claim.overrides,
  });
  return id;
}

/** The claim of `insertClaimOf` on documents of its own. */
export async function insertClaim(
  tx: AppDatabase,
  writer: Writer,
  overrides: ClaimOverrides = {},
): Promise<{ claimId: string; documents: DocumentChain }> {
  const documents = await insertDocumentChain(tx, writer);
  return { claimId: await insertClaimOf(tx, writer, { of: documents, overrides }), documents };
}

export async function insertClaimEntry(
  tx: AppDatabase,
  writer: Writer,
  overrides: Partial<typeof supplierClaimEntry.$inferInsert> & { supplierClaimId: string },
): Promise<string> {
  const id = uuidv7();
  await tx.insert(supplierClaimEntry).values({
    ...stamp(writer),
    id,
    kind: 'settled_without_goods',
    quantityValue: '4',
    reason: 'Agreed by phone.',
    enteredByName: 'Corporate user',
    ...overrides,
  });
  return id;
}

export async function insertClaimReplacement(
  tx: AppDatabase,
  writer: Writer,
  replaced: { goodsReceiptLineId: string; supplierClaimId: string },
): Promise<string> {
  const id = uuidv7();
  await tx
    .insert(goodsReceiptClaimReplacement)
    .values({ ...stamp(writer), id, quantityValue: '4', ...replaced });
  return id;
}
