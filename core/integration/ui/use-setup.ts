import { useState } from 'react';
import type { Connection, SwitchFlowInput } from '@loomtiq/contracts';
import { newCommandId } from '@loomtiq/ui/form';
import { saveCommandOf, type DraftProblems } from './connection-draft';
import type { IntegrationApi } from './integration-api';
import { useConnectionTest } from './use-connection-test';
import { useOpenedConnection, type ReadySetup } from './use-opened-connection';
import { useSetupCommands, type SetupCommand } from './use-setup-commands';

function togglePauseCommand(connection: Connection): SetupCommand {
  return {
    kind: 'state',
    input: {
      commandId: newCommandId(),
      connectionId: connection.connectionId,
      version: connection.version,
      state: connection.state === 'paused' ? 'active' : 'paused',
    },
  };
}

/** The opened connection, its commands and its test, one at a time: `isLocked` while one runs. */
export function useSetup(api: IntegrationApi, connectionId: string | null) {
  const { state, changeDraft, reopen, reload, refresh } = useOpenedConnection(api, connectionId);
  const test = useConnectionTest(api);
  const [problems, setProblems] = useState<DraftProblems>({});
  const opened = state.kind === 'ready' ? state.opened : null;
  const commands = useSetupCommands(api, async (command, result) => {
    const isOnlyChange = result.version === (opened?.connection?.version ?? 0) + 1;
    if (opened === null || command.kind === 'create' || command.kind === 'edit') {
      test.clear();
      await reopen(result.connectionId);
      return;
    }
    if (!isOnlyChange) {
      // Someone else may have saved other settings than the ones tested.
      test.clear();
    }
    await refresh(opened, result);
  });

  function run(command: SetupCommand) {
    setProblems({});
    return commands.run(command);
  }

  function save({ adapters, opened: edited }: ReadySetup) {
    const adapter = adapters.find((installed) => installed.adapterKey === edited.draft.adapterKey);
    const made = saveCommandOf(edited, adapter);
    if ('problems' in made) {
      commands.clearProblem();
      setProblems(made.problems);
      return;
    }
    void run(made.command);
  }

  function dropChanges(openedId: string) {
    setProblems({});
    commands.clearProblem();
    test.clear();
    reload(openedId);
  }

  return {
    state,
    problems,
    commands,
    test,
    isLocked: commands.isBusy || commands.sendAgain !== null || test.isRunning,
    changeDraft,
    save,
    togglePause: (connection: Connection) => void run(togglePauseCommand(connection)),
    switchFlow: (input: Omit<SwitchFlowInput, 'commandId'>) =>
      void run({ kind: 'flow', input: { commandId: newCommandId(), ...input } }),
    dropChanges,
  };
}

export type Setup = ReturnType<typeof useSetup>;
