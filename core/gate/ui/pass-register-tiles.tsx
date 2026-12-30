import type { GatePassDirection, GatePassRegisterRow } from '@loomtiq/contracts';
import { InlineAlert, KpiTile, KpiTiles, textOrDash, type PagedState } from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import { isBranchToday } from './is-branch-today';
import type { BranchPostings } from './posting-banner';

type NewestPasses = PagedState<GatePassRegisterRow>;

interface PassesTodayTileProps {
  newest: NewestPasses;
  direction: GatePassDirection;
}

/** How many passes of one direction were issued today at the branch. */
function PassesTodayTile({ newest, direction }: PassesTodayTileProps) {
  const t = useMessages();
  const { timeZone } = useBranchClock();
  const label = t(`gate.register.tile.today.${direction}`);
  if (newest.kind !== 'ready') {
    return <KpiTile label={label} value={textOrDash(null)} />;
  }
  const now = new Date();
  const today = newest.rows.filter((row) => isBranchToday(row.issuedAt, now, timeZone));
  const count = today.filter((row) => row.direction === direction).length;
  // Newest first: when the whole page is of today, older passes of today can be on the next page.
  const isPartial = newest.nextPageToken !== null && today.length === newest.rows.length;
  return (
    <KpiTile
      label={label}
      value={isPartial ? t('gate.register.tile.today.atLeast', { count }) : String(count)}
      detail={t('gate.register.tile.today.detail')}
    />
  );
}

/** How the branch's documents stand with the connected system. */
function ConnectedSystemTile({ postings }: { postings: BranchPostings }) {
  const t = useMessages();
  const label = t('gate.register.tile.connected');
  if (postings.kind !== 'ready') {
    return (
      <KpiTile
        label={label}
        value={textOrDash(null)}
        detail={
          postings.kind === 'loading'
            ? undefined
            : t(`gate.register.tile.connected.${postings.kind}`)
        }
      />
    );
  }
  const { failed, pending } = postings.backlog;
  return (
    <KpiTile
      label={label}
      value={failed === 0 ? t('gate.register.tile.connected.ok') : String(failed)}
      valueTone={failed === 0 ? undefined : 'negative'}
      detail={t('gate.register.tile.connected.backlog', { failed, pending })}
    />
  );
}

/** Says which figure could not be read, with a retry of that read. */
function TileReadFailed({ title, onRetry }: { title: string; onRetry: () => void }) {
  const t = useMessages();
  return (
    <InlineAlert
      tone="error"
      title={title}
      action={{ label: t('list.error.retry'), button: true, onClick: onRetry }}
    />
  );
}

export interface PassRegisterTilesProps {
  newest: NewestPasses;
  onRetryNewest: () => void;
  /** Left out where the host does not read the connected system; the tile is then not shown. */
  postings?: BranchPostings;
}

/** The figures above the register. Two of them wait for approvals and returnable goods. */
export function PassRegisterTiles({ newest, onRetryNewest, postings }: PassRegisterTilesProps) {
  const t = useMessages();
  return (
    <>
      {newest.kind === 'failed' ? (
        <TileReadFailed title={t('gate.register.tile.today.failed')} onRetry={onRetryNewest} />
      ) : null}
      {postings?.kind === 'failed' ? (
        <TileReadFailed title={t('gate.posting.loadFailed')} onRetry={postings.onRetry} />
      ) : null}
      <KpiTiles>
        <KpiTile
          label={t('gate.register.tile.approval')}
          value={textOrDash(null)}
          detail={t('gate.register.tile.approval.reason')}
        />
        <PassesTodayTile newest={newest} direction="inbound" />
        <PassesTodayTile newest={newest} direction="outbound" />
        <KpiTile
          label={t('gate.register.tile.returnable')}
          value={textOrDash(null)}
          detail={t('gate.register.tile.returnable.reason')}
        />
        {postings ? <ConnectedSystemTile postings={postings} /> : null}
      </KpiTiles>
    </>
  );
}
