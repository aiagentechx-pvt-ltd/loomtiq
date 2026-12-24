import { useCallback, useEffect, useState } from 'react';
import type { Connection } from '@loomtiq/contracts';
import {
  draftOf,
  isDraftChanged,
  newConnectionDraft,
  type ConnectionDraft,
} from './connection-draft';
import type { Adapter, ConnectionResult, IntegrationApi } from './integration-api';

export interface OpenedConnection {
  /** As last read from the server. Null while a new connection is not saved. */
  connection: Connection | null;
  draft: ConnectionDraft;
  /** The version the draft is based on: behind `connection.version` once someone else changed it. */
  editVersion: number;
}

export interface ReadySetup {
  kind: 'ready';
  adapters: readonly Adapter[];
  opened: OpenedConnection;
}

type SetupState =
  { kind: 'loading' } | { kind: 'notFound' } | { kind: 'failed'; retry: () => void } | ReadySetup;

function openSaved(connection: Connection): OpenedConnection {
  return { connection, draft: draftOf(connection), editVersion: connection.version };
}

/**
 * A pause or a flow switch raises the version. When it was the only change, the draft moves on to
 * the new version. When someone else changed the connection too, the draft stays on its old
 * version, so that saving it is refused and nothing of theirs is lost.
 */
function keepDraft(
  opened: OpenedConnection,
  fresh: Connection,
  result: ConnectionResult,
): OpenedConnection {
  const isOnlyChange =
    fresh.version === result.version && result.version === opened.editVersion + 1;
  return {
    connection: fresh,
    draft: opened.draft,
    editVersion: isOnlyChange ? fresh.version : opened.editVersion,
  };
}

/** The connection on the setup screen with what the person typed, read again after every command. */
export function useOpenedConnection(
  api: Pick<IntegrationApi, 'adapters' | 'connections'>,
  connectionId: string | null,
) {
  const [state, setState] = useState<SetupState>({ kind: 'loading' });

  const read = useCallback(
    async (openedId: string | null, open: (fresh: Connection) => OpenedConnection) => {
      try {
        const [adapters, connections] = await Promise.all([api.adapters(), api.connections()]);
        const fresh = connections.rows.find((row) => row.connectionId === openedId);
        if (openedId !== null && fresh === undefined) {
          setState({ kind: 'notFound' });
          return;
        }
        const opened =
          fresh === undefined
            ? { connection: null, draft: newConnectionDraft, editVersion: 0 }
            : open(fresh);
        setState({ kind: 'ready', adapters: adapters.rows, opened });
      } catch {
        // Every failed read looks the same to the person, and trying again reads the same connection.
        setState({
          kind: 'failed',
          retry: () => {
            setState({ kind: 'loading' });
            void read(openedId, open);
          },
        });
      }
    },
    [api],
  );

  useEffect(() => {
    void read(connectionId, openSaved);
  }, [read, connectionId]);

  function setOpened(change: (opened: OpenedConnection) => OpenedConnection) {
    setState((now) => (now.kind === 'ready' ? { ...now, opened: change(now.opened) } : now));
  }

  return {
    state,
    changeDraft: (values: Partial<ConnectionDraft>) =>
      setOpened((opened) => ({ ...opened, draft: { ...opened.draft, ...values } })),
    /** Shows the connection as the server has it. What was typed is dropped. */
    reopen: (openedId: string) => read(openedId, openSaved),
    /** Reads the connection after a pause or a flow switch, and keeps what was typed. */
    refresh: (opened: OpenedConnection, result: ConnectionResult) =>
      read(result.connectionId, (fresh) =>
        isDraftChanged(opened.draft, opened.connection)
          ? keepDraft(opened, fresh, result)
          : openSaved(fresh),
      ),
  };
}
