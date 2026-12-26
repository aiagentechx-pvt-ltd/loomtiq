import type { GateStop, GateStopReason } from '@loomtiq/contracts';
import { InlineAlert, TextField } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { stopReasonLabel } from './stop-reason-fields';

/** Names the held vehicle the gate-in lets in and why it was held, with an optional note. */
export function LetInBanner(props: {
  stop: GateStop;
  reasons: readonly GateStopReason[];
  note: string;
  noteError: string | undefined;
  onNoteChange: (note: string) => void;
  onCancel: () => void;
}) {
  const { stop } = props;
  const t = useMessages();
  return (
    <>
      <InlineAlert
        tone="info"
        title={t('gate.stop.letIn.heldFor', {
          vehicle: stop.vehicleRef,
          reason: stopReasonLabel(props.reasons, stop.reasonCode),
        })}
        description={stop.note}
        action={{ label: t('gate.stop.letIn.cancel'), onClick: props.onCancel }}
      />
      <TextField
        labelKey="gate.stop.letIn.note"
        name="letInNote"
        value={props.note}
        multiline
        optional
        error={props.noteError}
        onChange={props.onNoteChange}
      />
    </>
  );
}
