import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { stampInsert, type WriteStamp } from '@loomtiq/write';
import { goodsReceiptPackageIssue } from './declared-package-schema';

export interface NewPackageIssue {
  goodsReceipt: { id: string; branchId: string };
  expectedReceiptUnitId: string;
  reasonCode: string;
  photoAttachmentIds: readonly string[];
  by: { id: string; name: string };
  stamp: WriteStamp;
}

/** Adds one issue row; earlier issues of the package stay as they are. */
export async function insertPackageIssue(tx: AppDatabase, issue: NewPackageIssue): Promise<string> {
  const id = uuidv7();
  await tx.insert(goodsReceiptPackageIssue).values({
    ...stampInsert({ ...issue.stamp, version: 1 }),
    id,
    branchId: issue.goodsReceipt.branchId,
    goodsReceiptId: issue.goodsReceipt.id,
    expectedReceiptUnitId: issue.expectedReceiptUnitId,
    reasonCode: issue.reasonCode,
    photoAttachmentIds: [...issue.photoAttachmentIds],
    flaggedAt: issue.stamp.at,
    flaggedById: issue.by.id,
    flaggedByName: issue.by.name,
  });
  return id;
}
