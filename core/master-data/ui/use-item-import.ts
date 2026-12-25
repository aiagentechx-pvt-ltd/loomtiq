import { useState } from 'react';
import { itemImportErrors, type ItemImportPreview } from '@loomtiq/contracts';
import { newCommandId, useHeldCommand } from '@loomtiq/ui/form';
import type { ItemFileFormats, ItemImportCommand } from './item-api';
import { fileRefusalText, useItemFile, type ItemImportApi } from './use-item-file';

export type ItemImportState = ReturnType<typeof useItemImport>;

/** A chosen file, what the server found in it, and its import. */
export function useItemImport(api: ItemImportApi) {
  const { upload, choose, clear, changeFormats, ...chosen } = useItemFile(api);
  const { held, send, notJudgedWords } = useHeldCommand<ItemImportCommand>();
  const [isSending, setIsSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [createdCount, setCreatedCount] = useState<number | null>(null);
  const { previewState, retryPreview } = chosen;
  const isClean = previewState.kind === 'read' && isCleanPreview(previewState.preview);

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
        clear();
      } else if (result.failure.code === itemImportErrors.rowsRefused.code) {
        setProblem(result.failure.message);
        // Such as a code taken since the preview: the new one shows which rows are refused.
        retryPreview();
      } else {
        setProblem(fileRefusalText(result.failure));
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
    changeFormats: (formats: ItemFileFormats) => {
      setProblem(null);
      changeFormats(formats);
    },
    chooseFile: (file: File) => {
      setProblem(null);
      setCreatedCount(null);
      void choose(file);
    },
  };
}

function isCleanPreview({ readyCount, refusedCount }: ItemImportPreview): boolean {
  return readyCount > 0 && refusedCount === 0;
}
