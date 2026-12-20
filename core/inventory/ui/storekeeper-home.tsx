import { MainAside, ScanField, Stack } from '@loomtiq/ui/form';
import { greetingKey, PageFrame, useMessages, type Crumb } from '@loomtiq/ui/shell';
import { HomeWorkTiles } from './home-work-tiles';
import { NextUpCard } from './home-slot-cards';
import type { InventoryReadApi } from './inventory-read-api';
import type { MaterialRequestApi } from './material-request-api';
import { StockByStateCard } from './stock-by-state-card';
import type { StockCountApi } from './stock-count-api';
import { useHomeWork } from './use-home-work';
import { WatchOutCard } from './watch-out-card';

const crumbs: Crumb[] = [{ labelKey: 'nav.inventory' }, { labelKey: 'nav.inventory.home' }];

export interface StorekeeperHomeProps {
  api: InventoryReadApi;
  /** Called with the state's key; the app opens the stock explorer filtered to it. */
  onOpenState: (stateKey: string) => void;
  /** Called by the Open stock explorer link; without it the link is not drawn. */
  onOpenStock?: () => void;
  /** Who is greeted. Without it the title is the screen's name. */
  personName?: string;
  /** Called by the Waiting for put-away tile; without it the tile is not a button. */
  onOpenPutAway?: () => void;
  /** Reads the Ready to issue tile; without it the tile says it needs access to material requests. */
  requests?: Pick<MaterialRequestApi, 'boardSummary'>;
  /** Called by the Ready to issue tile; without it the tile is not a button. */
  onOpenAllocation?: () => void;
  /** Reads the Open counts tile; without it the tile says it needs access to stock counts. */
  counts?: Pick<StockCountApi, 'counts'>;
  /** Called by the Open counts tile; without it the tile is not a button. */
  onOpenCounts?: () => void;
}

/** The scan box of the mockup, turned off: looking up by scan is not built. */
function ScanSlot() {
  return (
    <div className="lq-page-actions">
      <ScanField
        labelKey="inventory.home.scan.label"
        hintKey="inventory.home.scan.reason"
        disabled
        autoFocus={false}
        onScan={() => {}}
      />
    </div>
  );
}

/** The four task tiles, then the task slot and the alerts beside the branch's stock by state. Reads only. */
export function StorekeeperHome({
  api,
  onOpenState,
  onOpenStock,
  personName,
  requests,
  counts,
  ...openers
}: StorekeeperHomeProps) {
  const t = useMessages();
  const work = useHomeWork({ api, requests, counts });
  return (
    <PageFrame
      crumbs={crumbs}
      // The hour is read on each render, as My Home does: an open page keeps its greeting until it renders again.
      titleKey={personName === undefined ? 'nav.inventory.home' : greetingKey(new Date())}
      titleVars={personName === undefined ? undefined : { name: personName }}
      subtitle={t('inventory.home.subtitle')}
      actions={<ScanSlot />}
    >
      <HomeWorkTiles work={work} {...openers} />
      <MainAside
        main={<NextUpCard />}
        aside={
          <Stack>
            <WatchOutCard
              work={work}
              onOpenPutAway={openers.onOpenPutAway}
              onOpenCounts={openers.onOpenCounts}
            />
            <StockByStateCard api={api} onOpenState={onOpenState} onOpenStock={onOpenStock} />
          </Stack>
        }
      />
    </PageFrame>
  );
}
