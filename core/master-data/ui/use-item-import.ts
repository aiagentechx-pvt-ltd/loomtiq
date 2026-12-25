import { useRef, useState } from 'react';
import {
  itemImportErrors,
  itemImportLimits,
  packingListFileFormats,
  type ItemImportPreview,
} from '@loomtiq/contracts';
import { newCommandId, useHeldCommand } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { WriteFailureBody } from '@loomtiq/write/envelope';
import type { ItemApi, ItemImportCommand, ItemImportFile } from './item-api';

const BYTES_PER_MEGABYTE = 1_000_000;
export const fileMegabytesMax = itemImportLimits.fileBytesMax / BYTES_PER_MEGABYTE;

export type ItemImportApi = Pick<ItemApi, 'importTemplateHref' | 'previewImport' | 'commitImport'>;

/** `failed` can be tried again as it is. A `refused` file must be corrected first. */
type PreviewState =
  | { kind: 'none' }
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'refused'; reason: string }
  | { kind: 'read'; preview: ItemImportPreview };

export type ItemImportState = ReturnType<typeof useItemImport>;

/** A chosen file, what the server found in it, and its import. */
export function useItemImport(api: ItemImportApi) {
  const t = useMessages();
  const { upload, choose, ...chosen } = useChosenFile(api);
  const { held, send, notJudgedWords } = useHeldCommand<ItemImportCommand>();
  const [isSending, setIsSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [createdCount, setCreatedCount] = useState<number | null>(null);
  const { previewState, retryPreview } = chosen;
  const isClean = previewState.kind === 'read' && canImport(previewState.preview);

  async function importItems() {
    const command = held ?? (upload && { ...upload, commandId: newCommandId() });
    if (!command) {
      return;
    }
    setIsSending(true);
    setProblem(null);
    try {
      const result = await send(command, api.commitImport.bind(api));
      if (result.ok) {
        setCreatedCount(result.record.items.length);
        choose(null);
      } else {
        setProblem(reasonOf(result.failure));
        if (result.failure.code === itemImportErrors.rowsRefused.code) {
          // Such as a code taken since the preview: the new one shows which rows are refused.
          retryPreview();
        }
      }
    } catch (error) {
      setProblem(notJudgedWords(error));
    } finally {
      setIsSending(false);
    }
  }

  return {
    ...chosen,
    problem,
    createdCount,
    isSending,
    /** The outcome of the last import is not known: only the same one can be sent. */
    isHeld: held !== null,
    canImport: isClean || held !== null,
    importItems,
    chooseFile: (file: File) => {
      setProblem(null);
      setCreatedCount(null);
      if (file.size > itemImportLimits.fileBytesMax) {
        choose(file, t('item.import.tooLarge', { megabytes: fileMegabytesMax }));
      } else {
        choose(file);
      }
    },
  };
}

function useChosenFile(api: ItemImportApi) {
  const t = useMessages();
  const [file, setFile] = useState<File | null>(null);
  const [previewState, setPreviewState] = useState<PreviewState>({ kind: 'none' });
  const lastRead = useRef(0);
  const fileFormat = file === null ? undefined : fileFormatOf(file);
  const upload = file && fileFormat ? { file, fileFormat } : null;

  async function readPreview(chosen: ItemImportFile) {
    lastRead.current += 1;
    const thisRead = lastRead.current;
    setPreviewState({ kind: 'loading' });
    const state = await previewStateOf(api, chosen);
    // Another file was chosen since: its own preview counts.
    if (thisRead === lastRead.current) {
      setPreviewState(state);
    }
  }

  function choose(next: File | null, refusal?: string) {
    lastRead.current += 1;
    setFile(next);
    if (next === null) {
      setPreviewState({ kind: 'none' });
      return;
    }
    const nextFormat = fileFormatOf(next);
    if (refusal !== undefined || !nextFormat) {
      setPreviewState({ kind: 'refused', reason: refusal ?? t('item.import.wrongFormat') });
      return;
    }
    void readPreview({ file: next, fileFormat: nextFormat });
  }

  return {
    upload,
    fileName: file?.name,
    previewState,
    choose,
    retryPreview: () => {
      if (upload) {
        void readPreview(upload);
      }
    },
  };
}

async function previewStateOf(api: ItemImportApi, chosen: ItemImportFile): Promise<PreviewState> {
  try {
    const result = await api.previewImport(chosen);
    return result.ok
      ? { kind: 'read', preview: result.record }
      : { kind: 'refused', reason: reasonOf(result.failure) };
  } catch {
    // No answer, or one that says nothing about the file. The page offers to try again.
    return { kind: 'failed' };
  }
}

function canImport({ readyCount, refusedCount }: ItemImportPreview): boolean {
  return readyCount > 0 && refusedCount === 0;
}

function fileFormatOf({ name }: File): ItemImportFile['fileFormat'] | undefined {
  return packingListFileFormats.find((format) => name.toLowerCase().endsWith(`.${format}`));
}

/** The reasons for the whole file. Those of single rows are in the preview. */
function reasonOf({ code, message, fields = [] }: WriteFailureBody): string {
  return fields.length === 0 || code === itemImportErrors.rowsRefused.code
    ? message
    : fields.map((field) => field.message).join(' ');
}
