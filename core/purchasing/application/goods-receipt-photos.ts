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

/** The files held by the receipt that no discrepancy lists: the receipt's own photos. */
export async function receiptPhotoIds(
  tx: AppDatabase,
  input: { goodsReceiptId: string; discrepancyPhotos: ReadonlyMap<string, readonly string[]> },
): Promise<string[]> {
  const onDiscrepancies = new Set([...input.discrepancyPhotos.values()].flat());
  const held = await listRecordAttachments(tx, receiptRecord(input.goodsReceiptId));
  return held.map((attachment) => attachment.attachmentId).filter((id) => !onDiscrepancies.has(id));
}
