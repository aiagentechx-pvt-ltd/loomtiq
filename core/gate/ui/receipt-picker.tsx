import { useId } from 'react';
import type { GateStopSummary } from '@loomtiq/contracts';
import { Checkbox } from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import type { ExpectedReceiptChoice } from './gate-api';
import { isBranchToday } from './is-branch-today';

/** A receipt to tick. A held vehicle names its receipts by number only, without the supplier. */
export type ReceiptChoice = Omit<ExpectedReceiptChoice, 'supplier'> &
  Partial<Pick<ExpectedReceiptChoice, 'supplier'>>;

/** The receipt's number and its supplier. */
export function receiptLabel({ expectedReceiptNumber, supplier }: ReceiptChoice): string {
  return supplier
    ? `${expectedReceiptNumber} · ${supplier.code} ${supplier.name}`
    : expectedReceiptNumber;
}

/** "Turned away 09:40: Seal broken", for a receipt whose vehicle did not come in. */
function NewestStopLine({ id, stop }: { id: string; stop: GateStopSummary }) {
  const t = useMessages();
  const clock = useBranchClock();
  const at = stop.decidedAt ?? stop.stoppedAt;
  const isToday = isBranchToday(at, new Date(), clock.timeZone);
  return (
    <p id={id} className="lq-section-note">
      {t(stop.status === 'held' ? 'gate.stop.newest.held' : 'gate.stop.newest.turnedAway', {
        time: isToday ? clock.formatTime(at) : clock.formatDateTime(at),
        reason: stop.reasonLabel ?? stop.reasonCode,
      })}
    </p>
  );
}

function ReceiptCheckbox(props: {
  choice: ReceiptChoice;
  isSelected: boolean;
  onToggle: () => void;
}) {
  const { choice } = props;
  const stop = choice.newestStop?.status === 'let_in' ? undefined : choice.newestStop;
  const stopLineId = useId();
  return (
    <>
      <Checkbox
        checked={props.isSelected}
        aria-describedby={stop ? stopLineId : undefined}
        onChange={props.onToggle}
      >
        {receiptLabel(choice)}
      </Checkbox>
      {stop ? <NewestStopLine id={stopLineId} stop={stop} /> : null}
    </>
  );
}

/** The expected receipts a vehicle brings, one checkbox each. */
export function ReceiptPicker(props: {
  choices: readonly ReceiptChoice[];
  selected: ReadonlySet<string>;
  error: string | undefined;
  onToggle: (id: string) => void;
}) {
  const t = useMessages();
  return (
    <fieldset>
      <legend>{t('gate.in.expectedReceipts')}</legend>
      {props.choices.map((choice) => (
        <ReceiptCheckbox
          key={choice.expectedReceiptId}
          choice={choice}
          isSelected={props.selected.has(choice.expectedReceiptId)}
          onToggle={() => props.onToggle(choice.expectedReceiptId)}
        />
      ))}
      {props.error ? <p className="lq-field-error">{props.error}</p> : null}
    </fieldset>
  );
}

/** The picked receipts after one of them is ticked or unticked. */
export function toggled(selected: ReadonlySet<string>, id: string): ReadonlySet<string> {
  const next = new Set(selected);
  if (!next.delete(id)) next.add(id);
  return next;
}
