import { useCallback, useState } from 'react';
import type { StockCheck } from '@loomtiq/contracts';
import { newCommandId, usePagedLoad } from '@loomtiq/ui/form';
import type { IntegrationApi } from './integration-api';
import { useCheckCommands } from './use-check-commands';

/** The connections to choose from, and the chosen one: the first, until a person chooses. */
function useConnectionChoice(api: IntegrationApi, startConnectionId: string | undefined) {
  const [chosenId, setChosenId] = useState(startConnectionId);
  const readConnections = useCallback(
    async () => ({ rows: (await api.health()).rows, nextPageToken: null }),
    [api],
  );
  const { state, retry } = usePagedLoad(readConnections);
  const connections = state.kind === 'ready' ? state.rows : [];
  return {
    connectionId: chosenId ?? connections[0]?.connection.id,
    choose: setChosenId,
    connections,
    loadKind: state.kind,
    reload: retry,
  };
}

/** What the page of the stock check shows, and how its parts follow a command or another connection. */
export function useReconcileScreen(api: IntegrationApi, startConnectionId: string | undefined) {
  const choice = useConnectionChoice(api, startConnectionId);
  const { connectionId } = choice;
  const [isUploadOpen, setIsUploadOpen] = useState(false);
  /** A file was imported, and no check compared it yet. */
  const [hasNewFile, setHasNewFile] = useState(false);
  const readLatest = useCallback(async () => {
    const check = connectionId === undefined ? null : await api.latestStockCheck(connectionId);
    const rows: StockCheck[] = check === null ? [] : [check];
    return { rows, nextPageToken: null };
  }, [api, connectionId]);
  // `useLoaded` has no retry, so the one check is read as a page of one row.
  const { state: latestCheck, retry: reloadCheck } = usePagedLoad(readLatest);

  const commands = useCheckCommands(api, ({ kind }) => {
    setIsUploadOpen(false);
    setHasNewFile(kind === 'import');
    if (kind === 'run') {
      reloadCheck();
    }
  });

  return {
    choice,
    latestCheck,
    reloadCheck,
    commands,
    hasNewFile,
    isUploadOpen,
    chooseConnection: (chosen: string) => {
      choice.choose(chosen);
      setHasNewFile(false);
      commands.dropRefusal();
    },
    openUpload: () => {
      commands.dropRefusal();
      setIsUploadOpen(true);
    },
    closeUpload: () => {
      setIsUploadOpen(false);
      commands.dropRefusal();
    },
    runCheck: (checkedConnectionId: string) =>
      void commands.run({
        kind: 'run',
        input: { commandId: newCommandId(), connectionId: checkedConnectionId },
      }),
  };
}

export type ReconcilePage = ReturnType<typeof useReconcileScreen>;
