import { useState } from 'react';
import type {
  SaveUnitMappingsInput,
  SetConnectionStateInput,
  SwitchFlowInput,
} from '@loomtiq/contracts';
import { useHeldCommand } from '@loomtiq/ui/form';
import type { WriteFailureBody } from '@loomtiq/write/envelope';
import type { SaveCommand } from './connection-draft';
import type { ConnectionResult, IntegrationApi } from './integration-api';

export type SetupCommand =
  | SaveCommand
  | { kind: 'state'; input: SetConnectionStateInput }
  | { kind: 'flow'; input: SwitchFlowInput }
  | { kind: 'unitMappings'; input: SaveUnitMappingsInput };

/** Why the last command did not go through. */
export type CommandProblem =
  { kind: 'refused'; failure: WriteFailureBody } | { kind: 'notJudged'; words: string };

function post(api: IntegrationApi, command: SetupCommand) {
  switch (command.kind) {
    case 'create':
      return api.createConnection(command.input);
    case 'edit':
      return api.editConnection(command.input);
    case 'state':
      return api.setConnectionState(command.input);
    case 'flow':
      return api.switchFlow(command.input);
    case 'unitMappings':
      return api.saveUnitMappings(command.input);
  }
}

/**
 * Sends the setup commands one at a time. While the result of one is not known it is held: the
 * page is locked, and `sendAgain` sends the same command with its id.
 */
export function useSetupCommands(
  api: IntegrationApi,
  onDone: (command: SetupCommand, result: ConnectionResult) => Promise<void>,
) {
  const { held, send, notJudgedWords } = useHeldCommand<SetupCommand>();
  const [isBusy, setIsBusy] = useState(false);
  const [problem, setProblem] = useState<CommandProblem | null>(null);

  async function run(command: SetupCommand) {
    setProblem(null);
    setIsBusy(true);
    try {
      const outcome = await send(command, (sent) => post(api, sent));
      if (outcome.ok) {
        await onDone(command, outcome.result);
      } else {
        setProblem({ kind: 'refused', failure: outcome.failure });
      }
    } catch (error) {
      setProblem({ kind: 'notJudged', words: notJudgedWords(error) });
    } finally {
      setIsBusy(false);
    }
  }

  return {
    run,
    problem,
    clearProblem: () => setProblem(null),
    isBusy,
    /** Null when the last command was judged, so there is nothing to send again. */
    sendAgain: held === null ? null : () => void run(held),
  };
}
