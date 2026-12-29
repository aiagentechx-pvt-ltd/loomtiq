import { attachToRecord, listRecordAttachments, type RecordRef } from '@loomtiq/files';
import { purchasingLimits, type SaveGoodsReceiptDraftInput } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import type { VerifiedAuthContext } from '@loomtiq/tenancy';
import { findPackageIssues } from '../infra/package-issue-repository';
import { invalid } from './errors';

export function receiptRecord(goodsReceiptId: string): RecordRef {
  return { module: 'purchasing', entity: 'goods_receipt', id: goodsReceiptId };
}

interface NamedPhoto {
  field: string;
  photoFileId: string;
}

type DraftPhotos = Pick<SaveGoodsReceiptDraftInput, 'lines' | 'photoFileIds'>;

/** Every photo a draft names, with the field that names it: on the receipt or on a discrepancy. */
function namedPhotos(input: DraftPhotos): NamedPhoto[] {
  const ownPhotos = [...new Set(input.photoFileIds)].map((photoFileId) => ({
    field: 'photoFileIds',
    photoFileId,
  }));
  const discrepancyPhotos = input.lines.flatMap((line, index) =>
    line.discrepancies.flatMap((discrepancy, discrepancyIndex) =>
      [...new Set(discrepancy.photoFileIds)].map((photoFileId) => ({
        field: `lines.${index}.discrepancies.${discrepancyIndex}.photoFileIds`,
        photoFileId,
      })),
    ),
  );
  return [...ownPhotos, ...discrepancyPhotos];
}

/**
 * A photo is evidence of one thing, so it stands in one place: on the receipt, on one discrepancy or
 * on one flagged package. Refuses the first photo named again, at the place that repeats it.
 */
async function assertPhotosInOnePlace(
  tx: AppDatabase,
  input: { goodsReceiptId: string; photos: readonly NamedPhoto[] },
): Promise<void> {
  const issues = await findPackageIssues(tx, input.goodsReceiptId);
  const placed = new Set<string>();
  for (const { field, photoFileId } of input.photos) {
    const flagged = issues.find((issue) => issue.photoAttachmentIds.includes(photoFileId));
    if (flagged) {
      throw invalid(
        field,
        `Photo ${photoFileId} belongs to the flagged package ${flagged.packageCode}.`,
      );
    }
    if (placed.has(photoFileId)) {
      throw invalid(field, `Photo ${photoFileId} is named in more than one place in this save.`);
    }
    placed.add(photoFileId);
  }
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

/** Attaches every photo a draft names, once each stands in one place only. */
export async function attachDraftPhotos(
  tx: AppDatabase,
  input: {
    auth: Pick<VerifiedAuthContext, 'userId'>;
    goodsReceiptId: string;
    draft: DraftPhotos;
  },
): Promise<void> {
  const { auth, goodsReceiptId } = input;
  const photos = namedPhotos(input.draft);
  await assertPhotosInOnePlace(tx, { goodsReceiptId, photos });
  const photoFileIds = photos.map(({ photoFileId }) => photoFileId);
  await attachReceiptPhotos(tx, { auth, goodsReceiptId, photoFileIds });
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

/** The photo files a goods receipt holds, wherever they are named. */
export async function heldPhotoIds(tx: AppDatabase, goodsReceiptId: string): Promise<string[]> {
  const held = await listRecordAttachments(tx, receiptRecord(goodsReceiptId));
  return held.map((attachment) => attachment.attachmentId);
}
