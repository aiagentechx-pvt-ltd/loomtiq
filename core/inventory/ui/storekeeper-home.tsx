import { MainAside, Stack } from '@loomtiq/ui/form';
import { greetingKey, PageFrame, useMessages, type Crumb } from '@loomtiq/ui/shell';
import { HomeScanBox, type HomeScanBoxProps } from './home-scan-box';
import { HomeWorkTiles } from './home-work-tiles';
import type { InventoryReadApi } from './inventory-read-api';
import { NextUpCard } from './next-up-card';
import { StockByStateCard } from './stock-by-state-card';
import type { StockCountApi } from './stock-count-api';
import { useHomeWork, type HomeRequestReads } from './use-home-work';
import { WatchOutCard } from './watch-out-card';

const crumbs: Crumb[] = [{ labelKey: 'nav.inventory' }, { labelKey: 'nav.inventory.home' }];

export interface StorekeeperHomeProps {
  api: InventoryReadApi;
  /** Called with the state's key; the app opens the stock explorer filtered to it. */
  onOpenState: (stateKey: string) => void;
  /** Called with what a scanned code names; without it the scan box is off. */
  onOpenScanned?: HomeScanBoxProps['onOpenScanned'];
  /** Called by the Open stock explorer link; without it the link is not drawn. */
  onOpenStock?: () => void;
  /** Who is greeted. Without it the title is the screen's name. */
  personName?: string;
  /** Called by the Waiting for put-away tile, the hold alert and the put-away rows of Next up; without it they have no action. */
  onOpenPutAway?: () => void;
  /** Reads the Ready to issue tile and the requests of Next up; without it both say they need access to material requests. */
  requests?: HomeRequestReads;
  /** Called by the Ready to issue tile; without it the tile is not a button. */
  onOpenAllocation?: () => void;
  /** Called by Start pick on a request with stock held for it; without it the button is off with its reason. */
  onStartPick?: (materialRequestId: string) => void;
  /** Reads the Open counts tile, the counts of Next up and those in review; without it the tile and Next up say they need access. */
  counts?: Pick<StockCountApi, 'counts'>;
  /** Called by the Open counts tile and the review alert; without it they have no action. */
  onOpenCounts?: () => void;
  /** Called by Open on a count of Next up with its id; without it the row has no action. */
  onOpenCount?: (stockCountId: string) => void;
}

/** The four task tiles, then the next work and the alerts beside the branch's stock by state. Reads only. */
export function StorekeeperHome({
  api,
  onOpenState,
  onOpenScanned,
  onOpenStock,
  personName,
  requests,
  onStartPick,
  counts,
  onOpenCount,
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
      actions={<HomeScanBox api={api} onOpenScanned={onOpenScanned} />}
    >
      <HomeWorkTiles work={work} {...openers} />
      <MainAside
        main={
          <NextUpCard
            work={work}
            onStartPick={onStartPick}
            onOpenPutAway={openers.onOpenPutAway}
            onOpenCount={onOpenCount}
          />
        }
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
