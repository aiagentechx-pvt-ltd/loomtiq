import { useState } from 'react';
import { useMessages } from '@loomtiq/ui/shell';
import { refusalText, type DeliveryCommand } from './delivery-actions';
import type { IntegrationApi } from './integration-api';
import { useOneCommand, type CommandProblem } from './use-one-command';

function post(api: DeliveryActionsApi, command: DeliveryCommand) {
  switch (command.kind) {
    case 'retry':
      return api.retryDeliveries(command.input);
    case 'ignore':
      return api.ignoreDelivery(command.input);
    case 'markPosted':
      return api.markPostedManually(command.input);
  }
}

type DeliveryActionsApi = Pick<
  IntegrationApi,
  'retryDeliveries' | 'ignoreDelivery' | 'markPostedManually'
>;

export interface DeliveryCommandHandlers {
  onAccepted: () => void;
  /** Someone else may have acted first, or the lost answer was a yes: what is on screen may be old. */
  onProblem: () => void;
}

/** Retry, ignore and mark posted, one at a time. A refusal names its documents. */
export function useDeliveryCommands(
  api: DeliveryActionsApi,
  { onAccepted, onProblem }: DeliveryCommandHandlers,
) {
  const t = useMessages();
  const [sent, setSent] = useState<DeliveryCommand | null>(null);
  const { run, problem, clearProblem, isBusy, sendAgain } = useOneCommand(
    (command: DeliveryCommand) => post(api, command),
    { onDone: onAccepted, onProblem },
  );

  function textOf(failed: CommandProblem): string {
    if (failed.kind === 'notJudged') {
      return failed.words;
    }
    return sent === null ? failed.failure.message : refusalText(failed.failure, sent, t);
  }

  return {
    run: (command: DeliveryCommand) => {
      setSent(command);
      return run(command);
    },
    problemText: problem === null ? null : textOf(problem),
    clearProblem,
    isBusy,
    isLocked: isBusy || sendAgain !== null,
    sendAgain,
  };
}

export type DeliveryCommands = ReturnType<typeof useDeliveryCommands>;
