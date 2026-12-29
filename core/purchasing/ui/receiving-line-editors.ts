import type { DiscrepancyDraft } from './discrepancy-form';
import { withTolerance } from './receiving-draft';
import type { ReceivingLineState } from './receiving-line';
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
  ui: Pick<ReturnType<typeof useReceivingUiState>, 'setShortLifeRefusal' | 'setDiscrepancyLineId'>,
) {
  const setLines: typeof storeLines = (update) => {
    // What a person accepted was judged on the lines as they were.
    ui.setShortLifeRefusal(null);
    storeLines(update);
  };
  function updateLine(next: ReceivingLineState) {
    const updated = withTolerance(next);
    setLines((current) =>
      current.map((line) =>
        line.purchaseOrderLineId === updated.purchaseOrderLineId ? updated : line,
      ),
    );
  }
  function addDiscrepancy(lineId: string, discrepancy: DiscrepancyDraft) {
    const current = lines.find((line) => line.purchaseOrderLineId === lineId);
    if (!current) return;
    updateLine({ ...current, discrepancies: [...current.discrepancies, discrepancy] });
    ui.setDiscrepancyLineId(null);
  }
  function setDisposition(
    lineId: string,
    discrepancyIndex: number,
    disposition: DiscrepancyDisposition,
  ) {
    setLines((current) =>
      current.map((line) =>
        line.purchaseOrderLineId === lineId
          ? withTolerance(withDisposition(line, discrepancyIndex, disposition))
          : line,
      ),
    );
  }
  function setConfirmMode(mode: ConfirmMode) {
    // Pressing the selected tile changes no decision, so what was accepted for short life stays.
    if (confirmModeOf(lines) === mode) return;
    setLines((current) => current.map((line) => withTolerance(withConfirmMode(line, mode))));
  }
  return { updateLine, addDiscrepancy, setDisposition, setConfirmMode };
}
