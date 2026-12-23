import { useState } from 'react';
import {
  moveToInspectionSchema,
  type MoveToInspectionInput,
  type WorklistRow,
} from '@loomtiq/contracts';
import {
  branchPlainDate,
  FormDialog,
  InlineAlert,
  Select,
  useHeldCommand,
  useIntentCommandId,
  type SelectOption,
} from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import type { QualityReadApi } from './quality-read-api';
import { receiptRefusalWords } from './receipt-refusal-words';

export interface MoveToInspectionDialogProps {
  api: QualityReadApi;
  row: WorklistRow;
  /** Every inspection place of the branch. The row's own place is left out here. */
  inspectionPlaces: readonly SelectOption<string>[];
  onClose: () => void;
  /** Runs once the move is saved, before the dialog closes. */
  onMoved: () => void;
}

/** Sends one move. The command id is made once per intent and reused on a retry. */
function useMove({ api, row, onMoved }: MoveToInspectionDialogProps) {
  const t = useMessages();
  const { timeZone } = useBranchClock();
  const [toLocationId, setToLocationId] = useState('');
  const [failure, setFailure] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const ids = useIntentCommandId();
  const { held, send, notJudgedWords } = useHeldCommand<MoveToInspectionInput>();

  function newCommand(): MoveToInspectionInput | undefined {
    return moveToInspectionSchema.safeParse({
      commandId: ids.commandIdFor(`${row.requestId}:${String(row.version)}:${toLocationId}`),
      businessDate: branchPlainDate(new Date(), timeZone),
      requestId: row.requestId,
      expectedRequestVersion: row.version,
      toLocationId,
    }).data;
  }

  async function confirm() {
    const command = held ?? newCommand();
    if (command === undefined) {
      setFailure(t('quality.move.error.invalid'));
      return;
    }
    setFailure(null);
    setIsBusy(true);
    try {
      const outcome = await send(command, (sent) => api.moveToInspection(sent));
      if (!outcome.ok) {
        setFailure(receiptRefusalWords(outcome.failure, t));
        return;
      }
      ids.finish();
      onMoved();
    } catch (error) {
      setFailure(notJudgedWords(error));
    } finally {
      setIsBusy(false);
    }
  }

  return {
    toLocationId,
    setToLocationId,
    failure,
    isBusy,
    isLocked: isBusy || held !== null,
    confirm,
  };
}

/** The other inspection places of the branch, to pick the one to move the lot to. */
export function MoveToInspectionDialog(props: MoveToInspectionDialogProps) {
  const t = useMessages();
  const { row, onClose } = props;
  const move = useMove(props);
  const otherPlaces = props.inspectionPlaces.filter(
    (place) => place.value !== row.place?.locationId,
  );

  return (
    <FormDialog
      open
      title={t('quality.move.title', { number: row.number })}
      confirmLabel={t('quality.move.confirm')}
      confirmDisabled={move.toLocationId === ''}
      busy={move.isBusy}
      onConfirm={() => void move.confirm()}
      onCancel={onClose}
    >
      {move.failure === null ? null : <InlineAlert tone="error" title={move.failure} />}
      <Select
        aria-label={t('quality.move.destination')}
        value={move.toLocationId}
        disabled={move.isLocked}
        options={[{ value: '', label: t('quality.move.choose') }, ...otherPlaces]}
        onChange={move.setToLocationId}
      />
    </FormDialog>
  );
}
