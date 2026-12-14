import type { StockCountSheet } from '@loomtiq/contracts';
import type { StockCountApi } from './stock-count-api';
import { useCountCommands, useSheetVersion } from './record-count-commands';
import {
  parseCountedQuantity,
  typedOf,
  useCountDrafts,
  type CountQuantityProblem,
} from './record-count-drafts';

export type { CountQuantityProblem };

export interface UseRecordCountsOptions {
  api: StockCountApi;
  sheet: StockCountSheet;
  canRecord: boolean;
  onSaved: () => void;
}

/** Counted quantities the user edits, saves in groups, and finishes. */
export function useRecordCounts(options: UseRecordCountsOptions) {
  const { sheet, canRecord } = options;
  const drafts = useCountDrafts(sheet);
  const versionState = useSheetVersion(sheet);
  const commands = useCountCommands({ ...options, drafts, versionState });
  const editable = canRecord && sheet.state === 'counting';
  const quantityLocked = commands.isSaving || commands.isFinishing;
  const canSave =
    editable &&
    !quantityLocked &&
    drafts.changedLines.length > 0 &&
    drafts.changedLines.every(
      (line) => parseCountedQuantity(typedOf(line, drafts.drafts), line.baseUnit) === null,
    );
  const canFinish =
    editable && !quantityLocked && drafts.changedLines.length === 0 && drafts.linesLeft === 0;

  return {
    editable,
    quantityLocked,
    quantityOf: drafts.quantityOf,
    problemOf: drafts.problemOf,
    setQuantity: drafts.setQuantity,
    failure: commands.failure,
    isSaving: commands.isSaving,
    isFinishing: commands.isFinishing,
    canSave,
    linesLeft: drafts.linesLeft,
    canFinish,
    save: commands.save,
    finish: commands.finish,
  };
}
