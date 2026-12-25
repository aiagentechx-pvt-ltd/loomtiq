import { KpiTile, KpiTiles, textOrDash } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import {
  NOT_CONNECTED,
  type PostingState,
  type TileCountState,
  type TileSource,
} from './inbound-tile-ports';
import type { InboundSummaryState } from './use-inbound-summary';
import { useTileCount } from './use-tile-count';

type Translate = ReturnType<typeof useMessages>;

export interface InboundSummaryTilesProps {
  summary: InboundSummaryState;
  /** Reads the gate's vehicles on site for the At gate tile; without it the tile says "Not connected yet", with `NO_ACCESS` that the user may not read it. */
  vehiclesOnSite?: TileSource;
  /** Reads the units awaiting put-away for its tile; without it the tile says "Not connected yet", with `NO_ACCESS` that the user may not read it. */
  awaitingPutAway?: TileSource;
  /** Makes the At gate tile a link to the gate page. */
  onOpenGate?: () => void;
  /** Makes the Awaiting put-away tile a link to the put-away queue. */
  onOpenPutAway?: () => void;
  /** How the branch's documents stand with the connected system; without it the tile says that none is connected. */
  postings?: PostingState;
  /** Makes the Posting issues tile a link to the runs of the connected system. */
  onOpenPostings?: () => void;
}

/** The tile props the board passes through from its host; the summary comes from the board itself. */
export type InboundTileProps = Omit<InboundSummaryTilesProps, 'summary'>;

interface PortTileProps {
  labelKey: MessageKey;
  detailKey: MessageKey;
  state: TileCountState;
  onOpen?: () => void;
}

/** A tile fed by another module: its count, or in words why it has none. A tile with no source or no access is not a link. */
function PortTile({ labelKey, detailKey, state, onOpen }: PortTileProps) {
  const t = useMessages();
  const label = t(labelKey);
  const noValue = textOrDash(null);
  switch (state.kind) {
    case 'ready':
      return (
        <KpiTile label={label} value={String(state.count)} detail={t(detailKey)} onOpen={onOpen} />
      );
    case 'failed':
      return (
        <KpiTile
          label={label}
          value={noValue}
          detail={t('purchasing.summary.tileError')}
          onOpen={onOpen}
        />
      );
    case 'not_connected':
      return (
        <KpiTile label={label} value={noValue} detail={t('purchasing.summary.notConnected')} />
      );
    case 'no_access':
      return <KpiTile label={label} value={noValue} detail={t('purchasing.summary.noAccess')} />;
    case 'loading':
      return <KpiTile label={label} value={noValue} onOpen={onOpen} />;
  }
}

/** A second press on Try again lands on a tile that is loading by then. It must not leave the page. */
const ignorePress = () => undefined;

/** The documents that did not reach the connected system. It stays a button while it tries again, so the person keeps the focus. */
function PostingIssuesTile({ postings, onOpen }: { postings: PostingState; onOpen?: () => void }) {
  const t = useMessages();
  const label = t('purchasing.summary.postingIssues');
  const noValue = textOrDash(null);
  switch (postings.kind) {
    case 'ready': {
      const { failed, pending } = postings.backlog;
      return (
        <KpiTile
          label={label}
          value={String(failed)}
          detail={t('purchasing.postings.figures', { failed, waiting: pending })}
          detailTone={failed > 0 ? 'negative' : undefined}
          onOpen={onOpen}
        />
      );
    }
    case 'failed':
      return (
        <KpiTile
          label={label}
          value={noValue}
          detail={t('purchasing.postings.loadFailed')}
          detailTone="negative"
          onOpen={postings.onRetry}
        />
      );
    case 'loading':
      return (
        <KpiTile label={label} value={noValue} detail={t('list.loading')} onOpen={ignorePress} />
      );
    case 'no_access':
      return <KpiTile label={label} value={noValue} detail={t('purchasing.summary.noAccess')} />;
    case 'not_connected':
      return (
        <KpiTile
          label={label}
          value={noValue}
          detail={t('purchasing.row.notBuilt.connectedSystem')}
        />
      );
  }
}

interface SummaryTileContent {
  label: string;
  value: string;
  detail?: string;
  detailTone?: 'negative';
}

interface SummaryTileContents {
  expected: SummaryTileContent;
  unloading: SummaryTileContent;
  open: SummaryTileContent;
}

/** What the three summary tiles show; a failed summary only marks these three. */
function summaryTileContents(summary: InboundSummaryState, t: Translate): SummaryTileContents {
  const expectedLabel = t('purchasing.summary.expectedToday');
  const unloadingLabel = t('purchasing.stage.unloading');
  const openLabel = t('purchasing.summary.openGoodsReceipts');
  const noValue = textOrDash(null);
  if (summary.kind !== 'ready') {
    const detail = summary.kind === 'failed' ? t('purchasing.summary.tileError') : undefined;
    return {
      expected: { label: expectedLabel, value: noValue, detail },
      unloading: { label: unloadingLabel, value: noValue, detail },
      open: { label: openLabel, value: noValue, detail },
    };
  }
  const { value } = summary;
  const averageMinutes = value.unloadingAverageMinutes;
  return {
    expected: {
      label: expectedLabel,
      value: String(value.expectedToday),
      detail: t('purchasing.summary.overdue', { count: value.overdue }),
    },
    unloading: {
      label: unloadingLabel,
      value: String(value.unloading),
      detail:
        averageMinutes === null
          ? undefined
          : t('purchasing.summary.averageElapsed', { minutes: averageMinutes }),
    },
    open: {
      label: openLabel,
      value: String(value.openGoodsReceipts),
      detail: t('purchasing.summary.withDiscrepancies', { count: value.openWithDiscrepancies }),
      detailTone: value.openWithDiscrepancies > 0 ? 'negative' : undefined,
    },
  };
}

/** The mockup's six inbound tiles, in its order; each says in words when its own source is missing or failed. */
export function InboundSummaryTiles({
  summary,
  vehiclesOnSite,
  awaitingPutAway,
  onOpenGate,
  onOpenPutAway,
  postings = NOT_CONNECTED,
  onOpenPostings,
}: InboundSummaryTilesProps) {
  const t = useMessages();
  const vehiclesOnSiteState = useTileCount(vehiclesOnSite);
  const awaitingPutAwayState = useTileCount(awaitingPutAway);
  const { expected, unloading, open } = summaryTileContents(summary, t);
  return (
    <KpiTiles>
      <KpiTile {...expected} />
      <PortTile
        labelKey="purchasing.summary.atGate"
        detailKey="purchasing.summary.vehiclesOnSite"
        state={vehiclesOnSiteState}
        onOpen={onOpenGate}
      />
      <KpiTile {...unloading} />
      <KpiTile {...open} />
      <PortTile
        labelKey="purchasing.summary.awaitingPutAway"
        detailKey="purchasing.summary.units"
        state={awaitingPutAwayState}
        onOpen={onOpenPutAway}
      />
      <PostingIssuesTile postings={postings} onOpen={onOpenPostings} />
    </KpiTiles>
  );
}
