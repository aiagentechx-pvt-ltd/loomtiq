import { useCallback, useState } from 'react';
import { integrationOperationLimits, type StockSnapshotPreview } from '@loomtiq/contracts';
import { newCommandId, usePagedLoad } from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import { refusalSentence } from '@loomtiq/write/envelope';
import type {
  ImportStockSnapshot,
  IntegrationApi,
  IntegrationWriteResult,
} from './integration-api';
import { isClockTime, readStockFile, takenAtOf, type TakenAtDraft } from './stock-file-draft';

const BYTES_PER_MB = 1024 * 1024;
const { snapshotFileBytesMax } = integrationOperationLimits;

type PreviewAnswer = IntegrationWriteResult<StockSnapshotPreview>;

/** The chosen file, as a copy of its bytes, or why it cannot be used. */
function useChosenFile() {
  const t = useMessages();
  const [file, setFile] = useState<File | null>(null);
  const [fileProblem, setFileProblem] = useState<string | undefined>(undefined);

  async function choose(chosen: File) {
    setFile(null);
    if (chosen.size > snapshotFileBytesMax) {
      setFileProblem(
        t('integration.stockFile.tooLarge', { limit: snapshotFileBytesMax / BYTES_PER_MB }),
      );
      return;
    }
    try {
      setFile(await readStockFile(chosen));
      setFileProblem(undefined);
    } catch {
      // The browser gives no reason a person could use: the file was moved, changed or locked.
      setFileProblem(t('integration.stockFile.unreadable'));
    }
  }

  return { file, fileProblem, choose };
}

/** Previews the file once the date, the time and the file are there, and again after each change. */
export function useStockFileUpload(
  api: Pick<IntegrationApi, 'previewStockSnapshot'>,
  connectionId: string,
) {
  const t = useMessages();
  const clock = useBranchClock();
  const [draft, setDraft] = useState<TakenAtDraft>({ date: '', time: '' });
  const { file, fileProblem, choose } = useChosenFile();
  const takenAt = takenAtOf(draft, clock);

  const readPreview = useCallback(async () => {
    const isComplete = takenAt !== null && file !== null;
    const answers: PreviewAnswer[] = isComplete
      ? [await api.previewStockSnapshot({ connectionId, takenAt, file })]
      : [];
    return { rows: answers, nextPageToken: null };
  }, [api, connectionId, takenAt, file]);
  // A preview stores nothing, so a lost one locks nothing: it is read like a list, with a retry.
  const { state, retry } = usePagedLoad(readPreview);
  const answer = state.kind === 'ready' ? state.rows[0] : undefined;
  const preview = answer?.ok ? answer.result : null;
  const isClean = preview !== null && preview.issueCount === 0 && preview.rowCount > 0;
  const isSkippedTime = takenAt === null && draft.date !== '' && isClockTime(draft.time);

  return {
    draft,
    setDraft,
    timeZone: clock.timeZone,
    timeProblem: isSkippedTime ? t('integration.stockFile.skippedTime') : undefined,
    file,
    fileProblem,
    choose,
    isPreviewing: state.kind === 'loading' && takenAt !== null && file !== null,
    hasPreviewFailed: state.kind === 'failed',
    retryPreview: retry,
    preview,
    refusal: answer === undefined || answer.ok ? null : refusalSentence(answer.failure),
    /** Null until a preview of exactly these values found no problem. */
    commandOf: (): ImportStockSnapshot | null =>
      isClean && takenAt !== null && file !== null
        ? { commandId: newCommandId(), connectionId, takenAt, file }
        : null,
    isClean,
  };
}

export type StockFileUploadState = ReturnType<typeof useStockFileUpload>;
