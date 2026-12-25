import type { IntegrationBacklog } from '@loomtiq/contracts';
import { runsAddress } from '../integration/connector-addresses';
import { useBranchBacklog, type PostingsApi } from '../integration/posting-state';
import { postingsRows } from './executive-export-rows';
import type { OpenPath } from './executive-paths';
import { useExportedPart } from './exported-figures';
import { MeasureTile, ReadStatus, type TileFigures, type Translate } from './measure-tile';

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

const waiting = { kind: 'loading' } as const;

/** Draws nothing, but keeps the export waiting until it is known whether there is a tile. */
function UnknownConnection() {
  useExportedPart('postings', waiting, () => []);
  return null;
}

export interface PostingsTileProps {
  api: PostingsApi;
  /** The branch the person works at. The backlog is counted there. */
  branchId: string;
  onOpenPath: OpenPath;
}

/**
 * The documents that have not reached the external system. Nothing is drawn until the branch is known
 * to have a connection.
 */
export function PostingsTile({ api, branchId, onOpenPath }: PostingsTileProps) {
  const backlog = useBranchBacklog(api, branchId);
  if (backlog.kind === 'checking') {
    return <UnknownConnection />;
  }
  if (backlog.kind !== 'connected') {
    return null;
  }
  const { connectionId, measures } = backlog;
  return (
    <>
      <MeasureTile
        part="postings"
        labelKey="overview.executive.tile.postings"
        measures={measures}
        figuresOf={postingsFigures}
        rowsOf={postingsRows}
        onOpen={() => {
          // The runs of the branch's connection, or of all when it is not known.
          onOpenPath(runsAddress(connectionId));
        }}
      />
      <ReadStatus kind={measures.read.kind} subjectKey="overview.executive.tile.postings" />
    </>
  );
}
