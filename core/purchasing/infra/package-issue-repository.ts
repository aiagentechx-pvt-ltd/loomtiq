import { asc, eq } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { stampInsert, type WriteStamp } from '@loomtiq/write';
import { expectedReceiptUnit, goodsReceiptPackageIssue } from './declared-package-schema';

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

/** Every issue flagged on a goods receipt in the caller's scope, oldest first, with its package's codes. */
export function findPackageIssues(tx: AppDatabase, goodsReceiptId: string) {
  return tx
    .select({
      id: goodsReceiptPackageIssue.id,
      packageId: expectedReceiptUnit.id,
      packageCode: expectedReceiptUnit.packageCode,
      packageLabel: expectedReceiptUnit.label,
      reasonCode: goodsReceiptPackageIssue.reasonCode,
      photoAttachmentIds: goodsReceiptPackageIssue.photoAttachmentIds,
      flaggedAt: goodsReceiptPackageIssue.flaggedAt,
      flaggedById: goodsReceiptPackageIssue.flaggedById,
      flaggedByName: goodsReceiptPackageIssue.flaggedByName,
    })
    .from(goodsReceiptPackageIssue)
    .innerJoin(
      expectedReceiptUnit,
      eq(expectedReceiptUnit.id, goodsReceiptPackageIssue.expectedReceiptUnitId),
    )
    .where(eq(goodsReceiptPackageIssue.goodsReceiptId, goodsReceiptId))
    .orderBy(asc(goodsReceiptPackageIssue.id));
}

export async function hasPackageIssue(tx: AppDatabase, goodsReceiptId: string): Promise<boolean> {
  const [issue] = await tx
    .select({ id: goodsReceiptPackageIssue.id })
    .from(goodsReceiptPackageIssue)
    .where(eq(goodsReceiptPackageIssue.goodsReceiptId, goodsReceiptId))
    .limit(1);
  return issue !== undefined;
}
