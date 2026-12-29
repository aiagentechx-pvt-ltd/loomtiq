import type { AppDatabase } from '@loomtiq/db';
import { attachToRecord, listAttachmentsOfRecords } from '@loomtiq/files';

const DEFECT_LINE = { module: 'quality', entity: 'defect_record' } as const;

/**
 * Attaches uploaded files to a defect line, in the transaction that records the line. A file that is
 * not available, not the caller's or held by another record refuses the command naming `attachments`.
 */
export async function attachDefectPhotos(
  tx: AppDatabase,
  input: { userId: string; lineId: string; photoFileIds: readonly string[] },
): Promise<void> {
  await attachToRecord(tx, {
    auth: { userId: input.userId },
    attachmentIds: input.photoFileIds,
    record: { ...DEFECT_LINE, id: input.lineId },
  });
}

/** The ids of the photos of each defect line, by line id: one statement however many lines. */
export async function photoIdsOfDefects(
  tx: AppDatabase,
  lineIds: readonly string[],
): Promise<ReadonlyMap<string, readonly string[]>> {
  const photos = await listAttachmentsOfRecords(tx, DEFECT_LINE, lineIds);
  return new Map(
    [...photos].map(([lineId, held]) => [lineId, held.map((photo) => photo.attachmentId)]),
  );
}
