import { useState } from 'react';
import {
  branchPlainDate,
  useHeldCommand,
  useIntentCommandId,
  type CommandPlace,
} from '@loomtiq/ui/form';
import { useBranchClock } from '@loomtiq/ui/shell';
import type { GateStopWriteResult } from './gate-api';

/** Why the last press was not saved. The code is null when the server did not judge it. */
export interface StopFailure<Command> {
  /** What was sent, because the form may have changed since. */
  command: Command;
  code: string | null;
  message: string;
}

/**
 * Sends one stop command for each intent. While its result is not known (`held`), the caller sends
 * `held` again: the same command, with its id and its business date.
 */
export function useStopCommand<Command extends object>(options: {
  /** Where an unanswered command is kept when the screen closes. Without it, only while it is open. */
  place?: CommandPlace<Command>;
  post: (command: Command) => Promise<GateStopWriteResult>;
  onSaved: (command: Command) => void;
  onRefused: () => void;
}) {
  const { timeZone } = useBranchClock();
  const ids = useIntentCommandId();
  const { held, offer, send, dropOffer, notJudgedWords } = useHeldCommand(options.place);
  const [failure, setFailure] = useState<StopFailure<Command> | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  /** The id and the date of a new command. The same intent keeps its id. */
  function envelopeFor(intent: object) {
    return {
      commandId: ids.commandIdFor(JSON.stringify(intent)),
      businessDate: branchPlainDate(new Date(), timeZone),
    };
  }

  async function submit(command: Command) {
    setFailure(null);
    setIsBusy(true);
    try {
      const result = await send(command, options.post);
      if (result.ok) {
        ids.finish();
        options.onSaved(command);
        return;
      }
      setFailure({ ...result.failure, command });
      options.onRefused();
    } catch (error) {
      setFailure({ command, code: null, message: notJudgedWords(error) });
    } finally {
      setIsBusy(false);
    }
  }

  function drop() {
    dropOffer();
    setFailure(null);
  }

  return {
    held,
    offer,
    failure,
    isBusy,
    isLocked: isBusy || held !== null,
    envelopeFor,
    submit,
    drop,
    clearFailure: () => setFailure(null),
  };
}
