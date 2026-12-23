import { useState } from 'react';
import { dispatchErrors, type CancelDispatchInput } from '@loomtiq/contracts';
import { branchPlainDate, useHeldCommand, useIntentCommandId } from '@loomtiq/ui/form';
import { useBranchClock, useMessages, type MessageKey } from '@loomtiq/ui/shell';
import type { ShippingApi } from './shipping-api';

export type CancelDispatchApi = Pick<ShippingApi, 'cancelDispatch'>;

/** The dispatch as the board read it: its version goes back as `expectedVersion`. */
export interface CancelTarget {
  dispatchId: string;
  version: number;
}

export interface UseCancelDispatchOptions {
  api: CancelDispatchApi;
  target: CancelTarget;
  onCancelled: () => void;
  /** The dispatch is no longer ready: the words say why. The board tells them and reloads. */
  onMovedOn: (words: string) => void;
}

/** The refusals that say the dispatch is no longer ready: the board must stop offering Cancel. */
const movedOnWords: Readonly<Record<string, MessageKey>> = {
  [dispatchErrors.dispatchAlreadyShipped.code]: 'shipping.cancel.error.alreadyShipped',
  [dispatchErrors.dispatchCancelled.code]: 'shipping.cancel.error.cancelled',
};

/**
 * The one cancel command of a dispatch and a reason. Its id is kept until the server judges it, so a
 * lost answer is sent again with the same id and body; a new reason after a refusal is a new intent.
 */
export function useCancelDispatch(options: UseCancelDispatchOptions) {
  const { api, target, onCancelled, onMovedOn } = options;
  const t = useMessages();
  const { timeZone } = useBranchClock();
  const ids = useIntentCommandId();
  const { held, send, notJudgedWords } = useHeldCommand<CancelDispatchInput>();
  const [reason, setReason] = useState('');
  const [failure, setFailure] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const newCommand = (): CancelDispatchInput => {
    const intent = {
      dispatchId: target.dispatchId,
      expectedVersion: target.version,
      reason: reason.trim(),
    };
    return {
      commandId: ids.commandIdFor(JSON.stringify(intent)),
      businessDate: branchPlainDate(new Date(), timeZone),
      ...intent,
    };
  };

  /** True when the dispatch is cancelled. */
  async function confirm(): Promise<boolean> {
    if (reason.trim() === '' && held === null) {
      return false;
    }
    setFailure(null);
    setIsBusy(true);
    try {
      const outcome = await send(held ?? newCommand(), (sent) => api.cancelDispatch(sent));
      ids.finish();
      if (outcome.ok) {
        onCancelled();
        return true;
      }
      const movedOn = movedOnWords[outcome.failure.code];
      if (movedOn === undefined) {
        setFailure(outcome.failure.message);
        return false;
      }
      onMovedOn(t(movedOn));
      return false;
    } catch (error) {
      setFailure(notJudgedWords(error));
      return false;
    } finally {
      setIsBusy(false);
    }
  }

  return {
    reason,
    setReason,
    failure,
    isBusy,
    isLocked: isBusy || held !== null,
    confirm,
  };
}
