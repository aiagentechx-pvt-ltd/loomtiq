import { useState } from 'react';
import { useHeldCommand, useIntentCommandId } from '@loomtiq/ui/form';
import type { WriteFailureBody } from '@loomtiq/write/envelope';
import type { ProductionWriteResult } from './production-api';

/** A command that may be sent once; it says why it was not done. */
interface CommandOptions<Command, Result> {
  send: (command: Command) => Promise<ProductionWriteResult<Result>>;
  refusalWords: (failure: WriteFailureBody) => string;
  onDone: (result: Result) => void;
}

/**
 * One command of a dialog. Its id is made once for what is asked and is kept until the server judges
 * it, so an answer that was lost is asked for again with the same id and body.
 */
export function useProductionCommand<Command extends { commandId: string }, Result>({
  send: post,
  refusalWords,
  onDone,
}: CommandOptions<Command, Result>) {
  const ids = useIntentCommandId();
  const { held, send, notJudgedWords } = useHeldCommand<Command>();
  const [failure, setFailure] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  async function run(commandWith: (commandId: string) => Command, intent: string) {
    if (isBusy) {
      return;
    }
    setFailure(null);
    setIsBusy(true);
    try {
      const outcome = await send(held ?? commandWith(ids.commandIdFor(intent)), post);
      ids.finish();
      if (outcome.ok) {
        onDone(outcome.result);
      } else {
        setFailure(refusalWords(outcome.failure));
      }
    } catch (error) {
      setFailure(notJudgedWords(error));
    } finally {
      setIsBusy(false);
    }
  }

  return { run, failure, isBusy, isLocked: isBusy || held !== null };
}
