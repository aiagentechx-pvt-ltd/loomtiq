import { useState } from 'react';
import { useHeldCommand } from '@loomtiq/ui/form';
import type { WriteFailureBody } from '@loomtiq/write/envelope';
import type { IntegrationWriteResult } from './integration-api';

/** Why the last command did not go through. */
export type CommandProblem =
  { kind: 'refused'; failure: WriteFailureBody } | { kind: 'notJudged'; words: string };

export interface CommandHandlers<Command, Result> {
  onDone: (command: Command, result: Result) => Promise<void> | void;
  /** The command was refused, or its result is not known. */
  onProblem?: () => void;
}

/**
 * Sends the commands of a page one at a time. While the result of one is not known it is held: the
 * page is locked, and `sendAgain` sends the same command with its id.
 */
export function useOneCommand<Command extends object, Result>(
  post: (command: Command) => Promise<IntegrationWriteResult<Result>>,
  { onDone, onProblem }: CommandHandlers<Command, Result>,
) {
  const { held, send, notJudgedWords } = useHeldCommand<Command>();
  const [isBusy, setIsBusy] = useState(false);
  const [problem, setProblem] = useState<CommandProblem | null>(null);

  async function run(command: Command) {
    setProblem(null);
    setIsBusy(true);
    try {
      const outcome = await send(command, post);
      if (outcome.ok) {
        await onDone(command, outcome.result);
      } else {
        setProblem({ kind: 'refused', failure: outcome.failure });
        onProblem?.();
      }
    } catch (error) {
      setProblem({ kind: 'notJudged', words: notJudgedWords(error) });
      onProblem?.();
    } finally {
      setIsBusy(false);
    }
  }

  return {
    run,
    problem,
    clearProblem: () => setProblem(null),
    /** For when a refusal is over. A command whose result is not known stays, and is offered again. */
    dropRefusal: () => {
      if (held === null) {
        setProblem(null);
      }
    },
    isBusy,
    /** Null when the last command was judged, so there is nothing to send again. */
    sendAgain: held === null ? null : () => void run(held),
  };
}
