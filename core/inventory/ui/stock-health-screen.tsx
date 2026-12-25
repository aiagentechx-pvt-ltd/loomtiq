import { ColumnPair } from '@loomtiq/ui/form';
import { CountAccuracyCard } from './count-accuracy-card';
import { IdleStockCard } from './idle-stock-table';
import { StockAgeCard } from './stock-age-card';
import { StockHealthTiles } from './stock-health-tiles';
import type { StockHealth } from './use-stock-health';
import { ZoneFillCard } from './zone-fill-card';

export interface StockHealthScreenProps {
  /** From `useStockHealth`, shared with the page's header so that its file has the same figures. */
  health: StockHealth;
}

/** How old the stock of the branch is, how full its zones are, what does not move and how exact the counts were. */
export function StockHealthScreen({ health }: StockHealthScreenProps) {
  return (
    <>
      <StockHealthTiles health={health} />
      <ColumnPair
        first={<StockAgeCard part={health.stockAge} />}
        second={<ZoneFillCard part={health.zoneFill} />}
      />
      <ColumnPair
        first={<IdleStockCard health={health} />}
        second={health.countAccuracy ? <CountAccuracyCard part={health.countAccuracy} /> : null}
      />
    </>
  );
}
