import { useState } from 'react';
import type { InspectionRun } from '@loomtiq/contracts';
import { Button, FormDialog, InlineAlert } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { unitsInspected } from './decision-header-facts';
import type { QualityInspectionApi } from './quality-inspection-api';
import { useFinishLot } from './use-characteristic-commands';

interface FinishLotDialogProps {
  api: QualityInspectionApi;
  run: InspectionRun;
  refresh: () => Promise<void>;
  onClose: () => void;
  /** Runs once the server has finished the lot, before the dialog closes. */
  onFinished: () => void;
}

/** How many units are finished and how many the standard needs. A refusal shows here and the dialog stays open. */
function FinishLotDialog({ api, run, refresh, onClose, onFinished }: FinishLotDialogProps) {
  const t = useMessages();
  const { finishLot, isBusy } = useFinishLot(api, refresh);
  const [problem, setProblem] = useState<string | null>(null);
  const { unitLabel, minimumUnits } = run.standard;

  async function confirm() {
    setProblem(null);
    const refusal = await finishLot(run.requestId, run.requestVersion);
    setProblem(refusal?.sentence ?? null);
    if (refusal !== null) return;
    onFinished();
    onClose();
  }

  return (
    <FormDialog
      open
      title={t('inspection.finishLot.title')}
      confirmLabel={t('inspection.finishLot.confirm')}
      busy={isBusy}
      onConfirm={() => void confirm()}
      onCancel={onClose}
    >
      {problem === null ? null : <InlineAlert tone="error" title={problem} />}
      <p>
        {t('inspection.finishLot.finished', {
          unitLabel,
          finished: unitsInspected(run),
          total: run.units.length,
        })}
      </p>
      <p>{t('inspection.finishLot.minimum', { minimum: minimumUnits })}</p>
    </FormDialog>
  );
}

export type FinishLotButtonProps = Omit<FinishLotDialogProps, 'onClose'> & {
  disabled: boolean;
  /** The id of the sentence that says why the button is disabled. */
  reasonId?: string | undefined;
};

/** The Finish lot button, and the dialog it opens. A lot that is finished cannot be finished again. */
export function FinishLotButton({ disabled, reasonId, ...dialog }: FinishLotButtonProps) {
  const t = useMessages();
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <Button
        disabled={disabled || dialog.run.state === 'finished'}
        aria-describedby={reasonId}
        onClick={() => setIsOpen(true)}
      >
        {t('inspection.capture.finishLot')}
      </Button>
      {isOpen ? <FinishLotDialog {...dialog} onClose={() => setIsOpen(false)} /> : null}
    </>
  );
}
