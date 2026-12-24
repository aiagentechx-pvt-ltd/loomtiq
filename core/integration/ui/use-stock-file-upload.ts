import { useCallback, useRef, useState } from 'react';
import { integrationOperationLimits, type StockSnapshotPreview } from '@loomtiq/contracts';
import { newCommandId, usePagedLoad, type PagedState } from '@loomtiq/ui/form';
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

export type PreviewState =
  /** The date, the time or the file is not there yet. */
  | { kind: 'incomplete' }
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'refused'; reason: string }
  | { kind: 'read'; preview: StockSnapshotPreview };

/** The chosen file, as a copy of its bytes, or why it cannot be used. */
function useChosenFile() {
  const t = useMessages();
  const [file, setFile] = useState<File | null>(null);
  const [fileProblem, setFileProblem] = useState<string | undefined>(undefined);
  const latestChoice = useRef(0);

  async function choose(chosen: File) {
    latestChoice.current += 1;
    const thisChoice = latestChoice.current;
    // A slow file must not replace one that was chosen after it.
    const isLatest = () => thisChoice === latestChoice.current;
    setFile(null);
    setFileProblem(undefined);
    if (chosen.size > snapshotFileBytesMax) {
      setFileProblem(
        t('integration.stockFile.tooLarge', { limit: snapshotFileBytesMax / BYTES_PER_MB }),
      );
      return;
    }
    try {
      const copy = await readStockFile(chosen);
      if (isLatest()) {
        setFile(copy);
      }
    } catch {
      // The browser gives no reason a person could use: the file was moved, changed or locked.
      if (isLatest()) {
        setFileProblem(t('integration.stockFile.unreadable'));
      }
    }
  }

  return { file, fileProblem, choose };
}

/** The date and time as typed, the instant they mean, and what is wrong with the time. */
function useTakenAt() {
  const t = useMessages();
  const clock = useBranchClock();
  const [draft, setDraft] = useState<TakenAtDraft>({ date: '', time: '' });
  const [hasLeftTime, setHasLeftTime] = useState(false);
  const takenAt = takenAtOf(draft, clock);

  function timeProblem(): string | undefined {
    if (isClockTime(draft.time)) {
      const isSkipped = takenAt === null && draft.date !== '';
      return isSkipped ? t('integration.stockFile.skippedTime') : undefined;
    }
    return hasLeftTime && draft.time !== '' ? t('integration.stockFile.wrongTime') : undefined;
  }

  return {
    draft,
    setDraft,
    /** A time is not called wrong before its field was left with something in it. */
    leaveTime: () => setHasLeftTime(draft.time !== ''),
    takenAt,
    timeZone: clock.timeZone,
    timeProblem: timeProblem(),
  };
}

function previewStateOf(state: PagedState<PreviewAnswer>, isComplete: boolean): PreviewState {
  if (!isComplete) {
    return { kind: 'incomplete' };
  }
  if (state.kind !== 'ready') {
    return { kind: state.kind };
  }
  const [answer] = state.rows;
  // The empty page is from before the values were complete. Their own read is about to start.
  if (answer === undefined) {
    return { kind: 'loading' };
  }
  return answer.ok
    ? { kind: 'read', preview: answer.result }
    : { kind: 'refused', reason: refusalSentence(answer.failure) };
}

/**
 * Previews the file once the date, the time and the file are there, and again after each change.
 * `onChange` hears of every change, so that the refusal of the values before it can go.
 */
export function useStockFileUpload(
  api: Pick<IntegrationApi, 'previewStockSnapshot'>,
  connectionId: string,
  onChange: () => void,
) {
  const { file, fileProblem, choose } = useChosenFile();
  const { takenAt, setDraft, ...takenAtField } = useTakenAt();

  const readPreview = useCallback(async () => {
    const answers: PreviewAnswer[] =
      takenAt === null || file === null
        ? []
        : [await api.previewStockSnapshot({ connectionId, takenAt, file })];
    return { rows: answers, nextPageToken: null };
  }, [api, connectionId, takenAt, file]);
  // A preview stores nothing, so a lost one locks nothing: it is read like a list, with a retry.
  const { state, retry } = usePagedLoad(readPreview);
  const previewState = previewStateOf(state, takenAt !== null && file !== null);
  const isClean =
    previewState.kind === 'read' &&
    previewState.preview.issueCount === 0 &&
    previewState.preview.rowCount > 0;

  return {
    ...takenAtField,
    changeTakenAt: (changed: Partial<TakenAtDraft>) => {
      onChange();
      setDraft((draft) => ({ ...draft, ...changed }));
    },
    file,
    fileProblem,
    choose: (chosen: File) => {
      onChange();
      void choose(chosen);
    },
    previewState,
    retryPreview: retry,
    isClean,
    /** Null until a preview of exactly these values found no problem. */
    importCommandOf: (): ImportStockSnapshot | null =>
      isClean && takenAt !== null && file !== null
        ? { commandId: newCommandId(), connectionId, takenAt, file }
        : null,
  };
}

export type StockFileUploadState = ReturnType<typeof useStockFileUpload>;
