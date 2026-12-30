import { useCallback, useState } from 'react';
import type { MessageKey, MessageValues } from '@loomtiq/i18n';
import type { Reachability } from '@loomtiq/mobile-kit';
import { FieldButton } from '@loomtiq/mobile-ui';
import { useWhenConnectionReturns } from '../connection/use-when-connection-returns';
import { useBusinessDate, type BusinessDateLoad } from '../putaway/putaway-queue';

/** The branch's business date, read when the step opens, when the connection returns, on demand and for each send. */
export function useStepDate(connection: Reachability) {
  const [round, setRound] = useState(0);
  const readDateAgain = useCallback(() => setRound((before) => before + 1), []);
  useWhenConnectionReturns(connection, readDateAgain);
  return { ...useBusinessDate(round), readDateAgain };
}

interface ConfirmChangeProps {
  words: { confirm: MessageKey; sending: MessageKey; noBranchDate: MessageKey };
  /** The values that the confirm label names. */
  confirmValues?: MessageValues;
  connection: Reachability;
  date: { businessDate: BusinessDateLoad; readDateAgain: () => void };
  sending: boolean;
  /** An earlier send has no answer: it goes again as it was, with its own date. */
  resend: boolean;
  onConfirm: () => void;
}

/** Confirm, with the reason when it is off, and Try again when the branch date could not be read. */
export function ConfirmChange(props: ConfirmChangeProps) {
  const { words, connection, date, sending, resend, onConfirm } = props;
  const dateReasons: Record<BusinessDateLoad['kind'], MessageKey | undefined> = {
    loading: 'floor.putaway.off.dateLoading',
    failed: 'floor.putaway.off.dateFailed',
    none: words.noBranchDate,
    date: undefined,
  };
  const offReason = (): MessageKey | undefined => {
    if (sending) return words.sending;
    if (connection === 'offline') return 'floor.off.needsNetwork';
    return resend ? undefined : dateReasons[date.businessDate.kind];
  };
  return (
    <>
      <FieldButton
        labelKey={words.confirm}
        labelValues={props.confirmValues}
        tone="primary"
        onPress={onConfirm}
        offReasonKey={offReason()}
      />
      {date.businessDate.kind === 'failed' && !resend && (
        <FieldButton labelKey="floor.putaway.tryAgain" onPress={date.readDateAgain} />
      )}
    </>
  );
}
