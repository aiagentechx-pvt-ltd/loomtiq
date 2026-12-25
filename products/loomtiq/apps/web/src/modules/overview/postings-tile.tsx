import { useCallback } from 'react';
import type { IntegrationBacklog } from '@loomtiq/contracts';
import type { IntegrationApi } from '@loomtiq/integration/ui';
import { useLoaded } from '@loomtiq/ui/form';
import { runsAddress } from '../integration/connector-addresses';
import { postingsRows } from './executive-export-rows';
import type { OpenPath } from './executive-paths';
import { useExportedPart } from './exported-figures';
import {
  MeasureTile,
  ReadStatus,
  useMeasures,
  type TileFigures,
  type Translate,
} from './measure-tile';

function postingsFigures(
  t: Translate,
  { pending, failed, olderThanOneDay }: IntegrationBacklog,
): TileFigures {
  return {
    value: String(pending + failed),
    detail: t('overview.executive.tile.failedAndOld', { failed, older: olderThanOneDay }),
    detailTone: failed > 0 || olderThanOneDay > 0 ? 'negative' : undefined,
  };
}

function BacklogTile({
  api,
  onOpen,
}: {
  api: Pick<IntegrationApi, 'backlog'>;
  onOpen: () => void;
}) {
  const measures = useMeasures(useCallback(() => api.backlog(), [api]));
  return (
    <>
      <MeasureTile
        part="postings"
        labelKey="overview.executive.tile.postings"
        measures={measures}
        figuresOf={postingsFigures}
        rowsOf={postingsRows}
        onOpen={onOpen}
      />
      <ReadStatus kind={measures.read.kind} subjectKey="overview.executive.tile.postings" />
    </>
  );
}

const waiting = { kind: 'loading' } as const;

/** Draws nothing, but keeps the export waiting until it is known whether there is a tile. */
function UnknownConnection() {
  useExportedPart('postings', waiting, () => []);
  return null;
}

export interface PostingsTileProps {
  api: Pick<IntegrationApi, 'health' | 'backlog'>;
  /** The branch the person works at. The backlog is counted there. */
  branchId: string;
  onOpenPath: OpenPath;
}

/**
 * The documents that have not reached the external system. Nothing is drawn until the branch is known
 * to have a connection: without one, zeros would say that everything was posted.
 */
export function PostingsTile({ api, branchId, onOpenPath }: PostingsTileProps) {
  const connections = useLoaded(useCallback(() => api.health(), [api]));
  if (connections.kind === 'loading') {
    return <UnknownConnection />;
  }
  // When the connections did not load, the figures still show: the backlog has its own answer.
  const branchHealth =
    connections.kind === 'ready'
      ? connections.value.rows.find(({ branch }) => branch.id === branchId)
      : undefined;
  if (connections.kind === 'ready' && branchHealth === undefined) {
    return null;
  }
  return (
    <BacklogTile
      api={api}
      onOpen={() => {
        // The runs of the branch's connection, or of all when it is not known.
        onOpenPath(runsAddress(branchHealth?.connection.id));
      }}
    />
  );
}
