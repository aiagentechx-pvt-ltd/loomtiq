import { useCallback, useState } from 'react';
import { useNavigate } from 'react-router';
import type { IntegrationBacklog } from '@loomtiq/contracts';
import { httpIntegrationApi, type IntegrationApi } from '@loomtiq/integration/ui';
import type { PostingState } from '@loomtiq/purchasing/ui';
import { useLoaded } from '@loomtiq/ui/form';
import type { MenuResponse } from '../../session/menu';
import { allows } from '../registry';
import { useMeasures } from '../use-measures';
import { runsAddress } from './connector-addresses';

export type PostingsApi = Pick<IntegrationApi, 'health' | 'backlog'>;

type BacklogRead =
  { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; value: IntegrationBacklog };

export type BranchBacklog =
  | { kind: 'checking' }
  | { kind: 'not_connected' }
  | {
      kind: 'connected';
      /** Where the runs of the branch's connection are, or the runs of all when it is not known. */
      runs: string;
      measures: { read: BacklogRead; retry: () => void };
    };

/** The answer from before the connection was known is null: the count itself is still to come. */
function countedOnly(
  read:
    Exclude<BacklogRead, { kind: 'ready' }> | { kind: 'ready'; value: IntegrationBacklog | null },
): BacklogRead {
  if (read.kind !== 'ready') {
    return read;
  }
  return read.value === null ? { kind: 'loading' } : { kind: 'ready', value: read.value };
}

/**
 * The backlog of the branch the person works at. It is counted only once the branch is known to
 * have a connection: without one, zeros would say that everything was posted. When the connections
 * did not load it is counted all the same, because it has its own answer.
 * Without a branch, as for a person who may not read it, nothing is asked and it stays `checking`.
 */
export function useBranchBacklog(api: PostingsApi, branchId: string | null): BranchBacklog {
  const connections = useLoaded(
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

  if (branchId === null || connections.kind === 'loading') {
    return { kind: 'checking' };
  }
  if (!isCounted) {
    return { kind: 'not_connected' };
  }
  return {
    kind: 'connected',
    runs: runsAddress(connectionId),
    measures: { read: countedOnly(read), retry },
  };
}

function postingStateOf(backlog: BranchBacklog): PostingState {
  switch (backlog.kind) {
    case 'checking':
      return { kind: 'loading' };
    case 'not_connected':
      return { kind: 'not_connected' };
    case 'connected': {
      const { read, retry } = backlog.measures;
      switch (read.kind) {
        case 'loading':
          return { kind: 'loading' };
        case 'failed':
          return { kind: 'failed', onRetry: retry };
        case 'ready':
          return { kind: 'ready', backlog: read.value };
      }
    }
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
    postings: branchId === null ? { kind: 'no_access' } : postingStateOf(backlog),
    onOpenPostings: () => {
      void navigate(backlog.kind === 'connected' ? backlog.runs : runsAddress());
    },
  };
}
