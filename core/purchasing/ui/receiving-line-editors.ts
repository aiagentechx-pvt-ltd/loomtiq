import type { DiscrepancyDraft } from './discrepancy-form';
import { withTolerance } from './receiving-draft';
import type { ReceivingLineState } from './receiving-line';
import { rowKeyOf } from './receiving-lots';
import type { useReceivingUiState } from './receiving-ui-state';
import {
  confirmModeOf,
  withConfirmMode,
  withDisposition,
  type ConfirmMode,
  type DiscrepancyDisposition,
} from './review-decision-rows';

/** The edits a clerk makes on the counted lines. Each drops what was accepted for short life. */
export function lineEditors(
  lines: ReceivingLineState[],
  storeLines: (update: (current: ReceivingLineState[]) => ReceivingLineState[]) => void,
  ui: Pick<ReturnType<typeof useReceivingUiState>, 'setShortLifeRefusal' | 'setDiscrepancyRowKey'>,
) {
  const setLines: typeof storeLines = (update) => {
    // What a person accepted was judged on the lines as they were.
    ui.setShortLifeRefusal(null);
    storeLines(update);
  };
  /** Changes one row, and judges every lot of its order line again. */
  function editRow(rowKey: string, edit: (line: ReceivingLineState) => ReceivingLineState) {
    setLines((current) => {
      const orderLineId = current.find((line) => rowKeyOf(line) === rowKey)?.purchaseOrderLineId;
      const edited = current.map((line) => (rowKeyOf(line) === rowKey ? edit(line) : line));
      return edited.map((line) =>
        line.purchaseOrderLineId === orderLineId ? withTolerance(line, edited) : line,
      );
    });
  }
  function updateLine(next: ReceivingLineState) {
    editRow(rowKeyOf(next), () => next);
  }
  function addDiscrepancy(rowKey: string, discrepancy: DiscrepancyDraft) {
    const current = lines.find((line) => rowKeyOf(line) === rowKey);
    if (!current) return;
    updateLine({ ...current, discrepancies: [...current.discrepancies, discrepancy] });
    ui.setDiscrepancyRowKey(null);
  }
  function setDisposition(
    rowKey: string,
    discrepancyIndex: number,
    disposition: DiscrepancyDisposition,
  ) {
    editRow(rowKey, (line) => withDisposition(line, discrepancyIndex, disposition));
  }
  function setConfirmMode(mode: ConfirmMode) {
    // Pressing the selected tile changes no decision, so what was accepted for short life stays.
    if (confirmModeOf(lines) === mode) return;
    setLines((current) => {
      const decided = current.map((line) => withConfirmMode(line, mode));
      return decided.map((line) => withTolerance(line, decided));
    });
  }
  return { updateLine, addDiscrepancy, setDisposition, setConfirmMode };
}
