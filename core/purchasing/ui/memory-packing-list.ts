import {
  commitPackingListSchema,
  packingListErrors,
  packingListImportSchema,
  type PackingListCommitResult,
} from '@loomtiq/contracts';
import { writeRefusal } from '@loomtiq/write/envelope';
import { packingListSamplePreview } from './packing-list-sample';
import type {
  PackingListCommitRequest,
  PackingListCommitOutcome,
  PackingListPreviewOutcome,
  PackingListPreviewRequest,
  PackingListTemplateOutcome,
} from './purchasing-read-api';

export type PackingListCommits = Map<
  string,
  { payloadKey: string; result: PackingListCommitResult }
>;

const SAMPLE_EXPECTED_RECEIPT_ID = '0199b2a0-7c31-7abc-8def-120000000002';

export function memoryPackingListTemplate(): PackingListTemplateOutcome {
  const bytes = new TextEncoder().encode('Supplier document number,Purchase order,Item code\n');
  return { ok: true, bytes: bytes.buffer };
}

export function memoryPreviewPackingList(
  request: PackingListPreviewRequest,
): PackingListPreviewOutcome {
  const parsed = packingListImportSchema.safeParse(request.request);
  if (!parsed.success) {
    return writeRefusal({
      code: 'WRITE-001',
      message: parsed.error.issues[0]?.message ?? 'Invalid.',
    });
  }
  const preview = packingListSamplePreview(request.file.name);
  return preview ? { ok: true, preview } : writeRefusal(packingListErrors.fileUnreadable);
}

/** Commits once per command id: the same id and payload return the stored result. */
export function memoryCommitPackingList(
  commits: PackingListCommits,
  request: PackingListCommitRequest,
): PackingListCommitOutcome {
  const parsed = commitPackingListSchema.safeParse(request.request);
  if (!parsed.success) {
    return writeRefusal({
      code: 'WRITE-001',
      message: parsed.error.issues[0]?.message ?? 'Invalid.',
    });
  }
  const { commandId } = parsed.data;
  const payloadKey = JSON.stringify([parsed.data, request.file.name]);
  const replay = commits.get(commandId);
  if (replay) {
    return replay.payloadKey === payloadKey
      ? { ok: true, result: replay.result }
      : writeRefusal({
          code: 'idempotency_conflict',
          message: 'This command id was already used with different content.',
        });
  }
  const preview = packingListSamplePreview(request.file.name);
  if (!preview) return writeRefusal(packingListErrors.fileUnreadable);
  if (preview.refusedCount > 0) return writeRefusal(packingListErrors.rowsRefused);
  if (preview.liveReceipt && !parsed.data.replaces) {
    return writeRefusal(packingListErrors.documentInUse);
  }
  const result = { commandId, expectedReceiptId: SAMPLE_EXPECTED_RECEIPT_ID, number: 'ER-0002' };
  commits.set(commandId, { payloadKey, result });
  return { ok: true, result };
}
