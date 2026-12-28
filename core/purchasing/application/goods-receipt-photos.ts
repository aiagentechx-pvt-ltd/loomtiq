import { attachToRecord, listRecordAttachments, type RecordRef } from '@loomtiq/files';
import { purchasingLimits } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import type { VerifiedAuthContext } from '@loomtiq/tenancy';
import { invalid } from './errors';

export function receiptRecord(goodsReceiptId: string): RecordRef {
  return { module: 'purchasing', entity: 'goods_receipt', id: goodsReceiptId };
}

/**
 * Attaches the photo files this receipt does not hold yet. Files it already holds are kept,
 * and nothing is removed from storage. A file that is not available, not the caller's or held
 * by another record refuses the save naming `attachments`. So does a total above the limit,
 * because the receipt's read could not show more.
 */
export async function attachReceiptPhotos(
  tx: AppDatabase,
  input: {
    auth: Pick<VerifiedAuthContext, 'userId'>;
    goodsReceiptId: string;
    photoFileIds: readonly string[];
  },
): Promise<void> {
  const record = receiptRecord(input.goodsReceiptId);
  const held = new Set(
    (await listRecordAttachments(tx, record)).map((attachment) => attachment.attachmentId),
  );
  const attachmentIds = [...new Set(input.photoFileIds)].filter((id) => !held.has(id));
  const total = held.size + attachmentIds.length;
  if (total > purchasingLimits.photosPerReceiptMax) {
    throw invalid(
      'attachments',
      `A goods receipt holds at most ${purchasingLimits.photosPerReceiptMax} photos; this save would make ${total}.`,
    );
  }
  await attachToRecord(tx, { auth: input.auth, attachmentIds, record });
}

/**
 * Attaches the photos of a package issue to its receipt. A photo the receipt already holds is
 * refused naming `photoFileIds`, because it would then stand in two places of the receipt.
 */
export async function attachPackageIssuePhotos(
  tx: AppDatabase,
  input: Parameters<typeof attachReceiptPhotos>[1],
): Promise<void> {
  if (input.photoFileIds.length === 0) {
    return;
  }
  const held = await listRecordAttachments(tx, receiptRecord(input.goodsReceiptId));
  const repeated = held.find(({ attachmentId }) => input.photoFileIds.includes(attachmentId));
  if (repeated) {
    throw invalid(
      'photoFileIds',
      `Photo ${repeated.attachmentId} is already on this goods receipt.`,
    );
  }
  await attachReceiptPhotos(tx, input);
}

/** The files held by the receipt that no discrepancy and no package issue lists: the receipt's own photos. */
export async function receiptPhotoIds(
  tx: AppDatabase,
  input: { goodsReceiptId: string; photosListedElsewhere: readonly string[] },
): Promise<string[]> {
  const listedElsewhere = new Set(input.photosListedElsewhere);
  const held = await listRecordAttachments(tx, receiptRecord(input.goodsReceiptId));
  return held.map((attachment) => attachment.attachmentId).filter((id) => !listedElsewhere.has(id));
}
