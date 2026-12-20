import { KpiTile, KpiTiles, textOrDash } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import type { InventoryReadApi } from './inventory-read-api';
import type { MaterialRequestApi } from './material-request-api';
import type { StockCountApi } from './stock-count-api';
import { useHomeWork, type HomeRead } from './use-home-work';

const COUNT_PLACES_SHOWN = 2;
const MORE_COUNTS_MARK = '+';
const PLACES_SEPARATOR = ', ';

interface TileFigures {
  value: string;
  detail?: string;
  detailTone?: 'negative';
}

interface WorkTileProps<Value> {
  labelKey: MessageKey;
  read: HomeRead<Value>;
  /** Names the access the app did not give; the put-away tile always has its read. */
  noAccessKey?: MessageKey;
  figuresOf: (value: Value) => TileFigures;
  onOpen?: () => void;
}

/** One tile: a dash with the reason while it loads, fails or has no access, the figures once read. */
function WorkTile<Value>({ labelKey, read, noAccessKey, figuresOf, onOpen }: WorkTileProps<Value>) {
  const t = useMessages();
  const label = t(labelKey);
  const dash = textOrDash(null);
  if (read.kind === 'loading') {
    return <KpiTile label={label} value={dash} detail={t('inventory.home.work.loading')} />;
  }
  if (read.kind === 'failed') {
    return <KpiTile label={label} value={dash} detail={t('inventory.home.work.failed')} />;
  }
  if (read.kind === 'noAccess') {
    return (
      <KpiTile label={label} value={dash} detail={t(noAccessKey ?? 'inventory.home.work.failed')} />
    );
  }
  return <KpiTile label={label} {...figuresOf(read.value)} onOpen={onOpen} />;
}

export interface HomeWorkTilesProps {
  api: InventoryReadApi;
  requests?: Pick<MaterialRequestApi, 'boardSummary'>;
  counts?: Pick<StockCountApi, 'counts'>;
  onOpenPutAway?: () => void;
  onOpenAllocation?: () => void;
  onOpenCounts?: () => void;
}

/** The storekeeper's four task counts. Each tile reads, fails and opens on its own. */
export function HomeWorkTiles(props: HomeWorkTilesProps) {
  const t = useMessages();
  const work = useHomeWork(props);
  return (
    <KpiTiles>
      <WorkTile
        labelKey="inventory.home.work.putAway.label"
        read={work.putAway}
        figuresOf={(counts) => ({
          value: String(counts.released),
          detail: t('inventory.home.work.putAway.detail', {
            toInspection: counts.to_inspection,
            qcHold: counts.qc_hold,
          }),
        })}
        onOpen={props.onOpenPutAway}
      />
      <WorkTile
        labelKey="inventory.home.work.readyToIssue.label"
        read={work.readyToIssue}
        noAccessKey="inventory.home.work.needsRequests"
        figuresOf={(summary) => ({
          value: String(summary.fullyCovered),
          detail: t('inventory.home.work.readyToIssue.detail', { short: summary.short }),
          detailTone: summary.short > 0 ? 'negative' : undefined,
        })}
        onOpen={props.onOpenAllocation}
      />
      <KpiTile
        label={t('inventory.home.work.transfers.label')}
        value={textOrDash(null)}
        detail={t('inventory.home.work.transfers.reason')}
      />
      <WorkTile
        labelKey="inventory.home.work.openCounts.label"
        read={work.openCounts}
        noAccessKey="inventory.home.work.needsCounts"
        figuresOf={({ rows, hasMore }) => {
          const places = new Set(rows.flatMap(({ places: held }) => held.map(({ code }) => code)));
          return {
            value: `${rows.length}${hasMore ? MORE_COUNTS_MARK : ''}`,
            detail: [...places].slice(0, COUNT_PLACES_SHOWN).join(PLACES_SEPARATOR) || undefined,
          };
        }}
        onOpen={props.onOpenCounts}
      />
    </KpiTiles>
  );
}
