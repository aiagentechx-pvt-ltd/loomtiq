import { useEffect, useRef, useState } from 'react';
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

/** Whether the page is still open. A slow answer must not move a user who has gone elsewhere. */
function useIsPageOpen() {
  const isPageOpen = useRef(true);
  useEffect(() => {
    isPageOpen.current = true;
    return () => {
      isPageOpen.current = false;
    };
  }, []);
  return isPageOpen;
}

/** The opened connection, its commands and its test, one at a time: `isLocked` while one runs. */
export function useSetup(
  api: IntegrationApi,
  connectionId: string | null,
  onCreated?: (connectionId: string) => void,
) {
  const { state, changeDraft, reopen, reload, refresh } = useOpenedConnection(api, connectionId);
  const [problems, setProblems] = useState<DraftProblems>({});
  const opened = state.kind === 'ready' ? state.opened : null;
  const test = useConnectionTest(api, opened?.connection ?? null);
  const isPageOpen = useIsPageOpen();
  const commands = useSetupCommands(api, async (command, result) => {
    if (opened !== null && (command.kind === 'state' || command.kind === 'flow')) {
      await refresh(opened, result);
      return;
    }
    if (command.kind === 'create' && onCreated) {
      if (isPageOpen.current) onCreated(result.connectionId);
      return;
    }
    await reopen(result.connectionId);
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
