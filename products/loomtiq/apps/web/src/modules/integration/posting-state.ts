import { useCallback, useState } from 'react';
import { useNavigate } from 'react-router';
import type { IntegrationBacklog } from '@loomtiq/contracts';
import { httpIntegrationApi, type IntegrationApi } from '@loomtiq/integration/ui';
import type { PostingState } from '@loomtiq/purchasing/ui';
import type { MenuResponse } from '../../session/menu';
import { allows } from '../registry';
import { useMeasures } from '../use-measures';
import { runsAddress } from './connector-addresses';

export type PostingsApi = Pick<IntegrationApi, 'health' | 'backlog'>;

type Read<Value> = ReturnType<typeof useMeasures<Value>>['read'];

export type BranchBacklog =
  /** There is no branch to ask for. */
  | { kind: 'not_asked' }
  | { kind: 'checking' }
  | { kind: 'not_connected' }
  | {
      kind: 'connected';
      /** Unknown when the connections did not load. */
      connectionId: string | undefined;
      retryConnections: () => void;
      measures: { read: Read<IntegrationBacklog>; retry: () => void };
    };

const stillToCount = { kind: 'loading' } as const;

/** While the connection is being looked up, `useBranchBacklog` loads null in place of a count. */
function isCountRead(read: Read<IntegrationBacklog | null>): read is Read<IntegrationBacklog> {
  return read.kind !== 'ready' || read.value !== null;
}

/**
 * The backlog of the branch the person works at. It is counted only once the branch is known to
 * have a connection: without one, zeros would say that everything was posted. When the connections
 * did not load it is counted all the same, because it has its own answer.
 */
export function useBranchBacklog(api: PostingsApi, branchId: string | null): BranchBacklog {
  const { read: connections, retry: retryConnections } = useMeasures(
    useCallback(() => (branchId === null ? Promise.resolve(null) : api.health()), [api, branchId]),
  );
  const connectionId =
    connections.kind === 'ready'
      ? connections.value?.rows.find(({ branch }) => branch.id === branchId)?.connection.id
      : undefined;
  const isCounted = connectionId !== undefined || connections.kind === 'failed';
  const { read, retry } = useMeasures(
    useCallback(() => (isCounted ? api.backlog() : Promise.resolve(null)), [api, isCounted]),
  );

  if (branchId === null) {
    return { kind: 'not_asked' };
  }
  if (connections.kind === 'loading') {
    return { kind: 'checking' };
  }
  if (!isCounted) {
    return { kind: 'not_connected' };
  }
  return {
    kind: 'connected',
    connectionId,
    retryConnections,
    // The same object as long as the read is the same: the export of the figures relies on it.
    measures: { read: isCountRead(read) ? read : stillToCount, retry },
  };
}

function connectedStateOf({
  connectionId,
  retryConnections,
  measures: { read, retry },
}: Extract<BranchBacklog, { kind: 'connected' }>): PostingState {
  switch (read.kind) {
    case 'loading':
      return { kind: 'loading' };
    case 'failed':
      return { kind: 'failed', onRetry: retry };
    case 'ready': {
      const isNothingOpen = read.value.failed === 0 && read.value.pending === 0;
      // Zeros at a branch that may have no connection would say that everything was posted.
      return connectionId === undefined && isNothingOpen
        ? { kind: 'failed', onRetry: retryConnections }
        : { kind: 'ready', backlog: read.value };
    }
  }
}

function postingStateOf(backlog: BranchBacklog): PostingState {
  switch (backlog.kind) {
    case 'not_asked':
      return { kind: 'no_access' };
    case 'checking':
      return { kind: 'loading' };
    case 'not_connected':
      return { kind: 'not_connected' };
    case 'connected':
      return connectedStateOf(backlog);
  }
}

/**
 * The postings of the branch, for the pages that show them, and the way to the runs. A person
 * without the right, or without a branch to count at, reads nothing and is told there is no access.
 */
export function usePostingState(menu: MenuResponse | null): {
  postings: PostingState;
  onOpenPostings: () => void;
} {
  const navigate = useNavigate();
  const [api] = useState(() => httpIntegrationApi());
  const branchId = allows(menu, 'integration.delivery.view')
    ? (menu?.activeBranchId ?? null)
    : null;
  const backlog = useBranchBacklog(api, branchId);
  return {
    postings: postingStateOf(backlog),
    onOpenPostings: () => {
      void navigate(runsAddress(backlog.kind === 'connected' ? backlog.connectionId : undefined));
    },
  };
}
